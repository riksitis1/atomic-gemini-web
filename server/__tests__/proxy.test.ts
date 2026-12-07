import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { createApp } from '../app.js';
import { signSessionToken, verifyPasscode, verifySessionToken } from '../auth.js';
import type { AppConfig } from '../config.js';

const TEST_CONFIG: AppConfig = {
  port: 0,
  isProduction: false,
  authRequired: true,
  appPasscode: 'secret-pass-123',
  sessionSecret: 'test-session-secret-0123456789abcdef',
  atomicBaseUrl: 'http://127.0.0.1:1337/v1',
  atomicModelId: 'huihui-qwen3.6-35b-a3b-claude-4.7-opus',
  atomicApiKey: 'not-needed'
};

function startTestServer(
  app: ReturnType<typeof createApp>
): Promise<{ baseUrl: string; close: () => Promise<void> }> {
  return new Promise((resolve, reject) => {
    const server = http.createServer(app);
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        reject(new Error('Failed to bind ephemeral port'));
        return;
      }
      resolve({
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: () =>
          new Promise((res, rej) => {
            server.close((err) => (err ? rej(err) : res()));
          })
      });
    });
  });
}

test('verifyPasscode handles matching, mismatched, and different-length inputs', () => {
  assert.equal(verifyPasscode('secret-pass-123', 'secret-pass-123'), true);
  assert.equal(verifyPasscode('secret-pass-124', 'secret-pass-123'), false);
  assert.equal(verifyPasscode('short', 'secret-pass-123'), false);
});

test('session tokens validate signature and expiration', () => {
  const now = 1_700_000_000_000;
  const validToken = signSessionToken(now + 60_000, TEST_CONFIG.sessionSecret);
  assert.equal(verifySessionToken(validToken, TEST_CONFIG.sessionSecret, now), true);
  assert.equal(verifySessionToken(validToken, 'wrong-secret', now), false);
  assert.equal(verifySessionToken(validToken, TEST_CONFIG.sessionSecret, now + 120_000), false);
  assert.equal(verifySessionToken('malformed-token', TEST_CONFIG.sessionSecret, now), false);
});

test('auth gate, thinking effort forwarding, and FIFO queue serialize concurrent requests', async () => {
  let activeUpstream = 0;
  let maxConcurrentUpstream = 0;
  let capturedBodies: Array<Record<string, unknown>> = [];

  const mockFetch: typeof fetch = async (input, init) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;

    if (url.endsWith('/models')) {
      return new Response(
        JSON.stringify({
          data: [{ id: 'huihui-qwen3.6-35b-a3b-claude-4.7-opus' }]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.endsWith('/props')) {
      return new Response(
        JSON.stringify({
          chat_template: '{% if enable_thinking %}<think>{% endif %}'
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.endsWith('/chat/completions')) {
      activeUpstream += 1;
      maxConcurrentUpstream = Math.max(maxConcurrentUpstream, activeUpstream);
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      capturedBodies.push(body);

      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        async start(controller) {
          await new Promise((r) => setTimeout(r, 40));
          controller.enqueue(
            encoder.encode('data: {"choices":[{"delta":{"content":"Hello"}}]}\n\n')
          );
          controller.enqueue(encoder.encode('data: [DONE]\n\n'));
          activeUpstream -= 1;
          controller.close();
        }
      });
      return new Response(stream, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' }
      });
    }

    return new Response('Not found', { status: 404 });
  };

  const app = createApp(TEST_CONFIG, {
    fetchImpl: mockFetch,
    clientDistDir: 'C:\\nonexistent-dist-dir'
  });
  const srv = await startTestServer(app);

  try {
    // 1. Unauthenticated /api/chat returns 401
    const unauthRes = await fetch(`${srv.baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'Hi' }] })
    });
    assert.equal(unauthRes.status, 401);

    // 2. Login sets session cookie
    const goodLogin = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: TEST_CONFIG.appPasscode })
    });
    assert.equal(goodLogin.status, 200);
    const cookieHeader = goodLogin.headers.get('set-cookie')!.split(';')[0];

    // 3. Model status detects thinking support
    const statusRes = await fetch(`${srv.baseUrl}/api/model/status`, {
      headers: { Cookie: cookieHeader }
    });
    const statusJson = (await statusRes.json()) as {
      online: boolean;
      modelMatched: boolean;
      supportsThinking: boolean;
    };
    assert.equal(statusJson.online, true);
    assert.equal(statusJson.modelMatched, true);
    assert.equal(statusJson.supportsThinking, true);

    // 4. Two concurrent chat requests serialize cleanly (maxConcurrentUpstream === 1)
    const [r1, r2] = await Promise.all([
      fetch(`${srv.baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
        body: JSON.stringify({
          messages: [{ role: 'user', content: 'First' }],
          temperature: 1.8,
          maxTokens: 20000,
          thinkingEffort: 'high'
        })
      }).then((r) => r.text()),
      fetch(`${srv.baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
        body: JSON.stringify({
          messages: [{ role: 'user', content: 'Second' }],
          thinkingEffort: 'off'
        })
      }).then((r) => r.text())
    ]);

    assert.equal(maxConcurrentUpstream, 1);
    assert.ok(r1.includes('"content":"Hello"'));
    assert.ok(r2.includes('event: queue'));
    assert.ok(r2.includes('"position":1'));
    assert.equal(capturedBodies[0]['reasoning_effort'], 'high');
    assert.equal(capturedBodies[0]['temperature'], 0.6);
    assert.equal(capturedBodies[0]['max_tokens'], 4096);
    assert.equal(capturedBodies[1]['reasoning_effort'], 'none');
    assert.equal(capturedBodies[1]['temperature'], 0.6);

    // 5. Tool-calling messages and tools array pass through cleanly
    const toolRes = await fetch(`${srv.baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
      body: JSON.stringify({
        messages: [
          { role: 'user', content: 'List files' },
          {
            role: 'assistant',
            content: null,
            tool_calls: [{ id: 'tc_1', type: 'function', function: { name: 'list_dir', arguments: '{}' } }]
          },
          { role: 'tool', tool_call_id: 'tc_1', content: 'package.json' }
        ],
        tools: [{ type: 'function', function: { name: 'list_dir', parameters: { type: 'object' } } }],
        tool_choice: 'auto'
      })
    });
    assert.equal(toolRes.status, 200);
    await toolRes.text();
    assert.equal(Array.isArray(capturedBodies[2]['tools']), true);
    assert.equal(capturedBodies[2]['tool_choice'], 'auto');
    assert.equal(capturedBodies[2]['temperature'], 0.3);
    assert.equal(capturedBodies[2]['max_tokens'], 8192);
  } finally {
    await srv.close();
  }
});
