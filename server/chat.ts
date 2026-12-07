import { Router, type Request, type Response } from 'express';
import type { AppConfig } from './config.js';
import {
  QueueAbortedError,
  QueueFullError,
  type QueueUpdate,
  type RequestQueue
} from './queue.js';

export interface ChatMessageInput {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: unknown[];
  tool_call_id?: string;
  name?: string;
}

export type ThinkingEffort = 'off' | 'low' | 'medium' | 'high';

interface AtomicModelsResponse {
  data?: Array<{ id?: string }>;
}

interface LlamaPropsResponse {
  chat_template?: string;
  default_generation_settings?: {
    params?: {
      reasoning_format?: string;
    };
  };
}

const VALID_ROLES = new Set(['system', 'user', 'assistant', 'tool']);
const VALID_EFFORTS = new Set<ThinkingEffort>(['off', 'low', 'medium', 'high']);

export function parseChatMessages(raw: unknown): ChatMessageInput[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 200) {
    return null;
  }

  const parsed: ChatMessageInput[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) {
      return null;
    }
    const obj = item as Record<string, unknown>;
    if (typeof obj.role !== 'string' || !VALID_ROLES.has(obj.role)) {
      return null;
    }
    const role = obj.role as ChatMessageInput['role'];

    if (obj.content !== null && typeof obj.content !== 'string') {
      return null;
    }
    if (typeof obj.content === 'string' && obj.content.length > 200_000) {
      return null;
    }
    if (obj.content === null && role !== 'assistant') {
      return null;
    }

    const msg: ChatMessageInput = {
      role,
      content: obj.content as string | null
    };

    if (Array.isArray(obj.tool_calls)) {
      msg.tool_calls = obj.tool_calls;
    }
    if (typeof obj.tool_call_id === 'string') {
      msg.tool_call_id = obj.tool_call_id;
    }
    if (typeof obj.name === 'string') {
      msg.name = obj.name;
    }

    parsed.push(msg);
  }

  return parsed;
}

async function detectThinkingSupport(
  config: AppConfig,
  fetchImpl: typeof fetch
): Promise<boolean> {
  const rootUrl = config.atomicBaseUrl.replace(/\/v1$/, '');
  try {
    const propsRes = await fetchImpl(`${rootUrl}/props`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${config.atomicApiKey}` },
      signal: AbortSignal.timeout(2500)
    });
    if (propsRes.ok) {
      const props = (await propsRes.json()) as LlamaPropsResponse;
      const tpl = props.chat_template ?? '';
      if (tpl) {
        return /enable_thinking|reasoning_effort|<think>|reasoning/i.test(tpl);
      }
      const rFmt = props.default_generation_settings?.params?.reasoning_format;
      if (typeof rFmt === 'string' && rFmt.length > 0 && rFmt !== 'none') {
        return true;
      }
    }
  } catch {
    // Fallback to model name heuristic if /props is unavailable.
  }

  return /qwen3|opus|think|reason|r1|qwq/i.test(config.atomicModelId);
}

function sendSseEvent(res: Response, event: string, data: unknown): void {
  if (res.writableEnded) return;
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

export function createChatRouter(
  config: AppConfig,
  queue: RequestQueue,
  fetchImpl: typeof fetch = fetch
): Router {
  const router = Router();
  let cachedSupportsThinking: boolean | null = null;

  router.get('/model/status', async (_req: Request, res: Response) => {
    try {
      const upstreamRes = await fetchImpl(`${config.atomicBaseUrl}/models`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${config.atomicApiKey}`
        },
        signal: AbortSignal.timeout(6000)
      });

      if (!upstreamRes.ok) {
        const text = await upstreamRes.text().catch(() => '');
        res.json({
          online: false,
          modelId: config.atomicModelId,
          modelMatched: false,
          supportsThinking: false,
          availableModels: [],
          queue: queue.getStats(),
          error: `Upstream returned HTTP ${upstreamRes.status}${text ? `: ${text.slice(0, 160)}` : ''}`
        });
        return;
      }

      const payload = (await upstreamRes.json()) as AtomicModelsResponse;
      const availableModels = Array.isArray(payload.data)
        ? payload.data.map((m) => m.id).filter((id): id is string => typeof id === 'string')
        : [];
      const modelMatched = availableModels.includes(config.atomicModelId);
      if (cachedSupportsThinking === null) {
        cachedSupportsThinking = await detectThinkingSupport(config, fetchImpl);
      }
      const supportsThinking = cachedSupportsThinking;

      res.json({
        online: true,
        modelId: config.atomicModelId,
        modelMatched,
        supportsThinking,
        availableModels,
        queue: queue.getStats()
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to reach local AI tunnel';
      res.json({
        online: false,
        modelId: config.atomicModelId,
        modelMatched: false,
        supportsThinking: false,
        availableModels: [],
        queue: queue.getStats(),
        error: message
      });
    }
  });

  router.post('/chat', async (req: Request, res: Response) => {
    const messages = parseChatMessages(req.body?.messages);
    if (!messages) {
      res.status(400).json({ error: 'Invalid messages payload.' });
      return;
    }

    const hasTools = Array.isArray(req.body?.tools) && req.body.tools.length > 0;
    // Lock optimal temperatures server-side: 0.3 for tool/code accuracy, 0.6 for general chat.
    const temperature = hasTools ? 0.3 : 0.6;

    const maxTokensCap = hasTools ? 8192 : 4096;
    const rawMaxTokens = req.body?.maxTokens;
    const maxTokens =
      typeof rawMaxTokens === 'number' && Number.isFinite(rawMaxTokens)
        ? Math.min(maxTokensCap, Math.max(1, Math.floor(rawMaxTokens)))
        : maxTokensCap;

    const rawEffort = req.body?.thinkingEffort;
    const thinkingEffort: ThinkingEffort | undefined =
      typeof rawEffort === 'string' && VALID_EFFORTS.has(rawEffort as ThinkingEffort)
        ? (rawEffort as ThinkingEffort)
        : undefined;

    const snapshot = queue.getStats();
    if (snapshot.waiting >= snapshot.maxWaiting) {
      res.status(429).json({
        error: `Queue is full (${snapshot.maxWaiting} waiting). Please try again shortly.`
      });
      return;
    }

    const requestAbort = new AbortController();
    // Abort queued wait or upstream generation if client disconnects early.
    res.on('close', () => {
      if (!res.writableEnded) {
        requestAbort.abort();
      }
    });

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    let release: (() => void) | null = null;
    try {
      release = await queue.acquire((update: QueueUpdate) => {
        sendSseEvent(res, 'queue', update);
      }, requestAbort.signal);

      const upstreamBody: Record<string, unknown> = {
        model: config.atomicModelId,
        messages,
        stream: true,
        temperature,
        max_tokens: maxTokens
      };
      if (hasTools) {
        upstreamBody.tools = req.body.tools;
      }
      if (req.body?.tool_choice !== undefined) {
        upstreamBody.tool_choice = req.body.tool_choice;
      }
      if (thinkingEffort) {
        upstreamBody.reasoning_effort = thinkingEffort === 'off' ? 'none' : thinkingEffort;
        upstreamBody.chat_template_kwargs = {
          enable_thinking: thinkingEffort !== 'off'
        };
      }

      const upstreamRes = await fetchImpl(`${config.atomicBaseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.atomicApiKey}`
        },
        body: JSON.stringify(upstreamBody),
        signal: requestAbort.signal
      });

      if (!upstreamRes.ok) {
        const errorText = await upstreamRes.text().catch(() => '');
        res.write(
          `data: ${JSON.stringify({
            error: {
              message: `Local AI returned HTTP ${upstreamRes.status}${errorText ? `: ${errorText.slice(0, 300)}` : ''}`
            }
          })}\n\n`
        );
        res.end();
        return;
      }

      if (!upstreamRes.body) {
        res.write(
          `data: ${JSON.stringify({ error: { message: 'Local AI returned an empty stream.' } })}\n\n`
        );
        res.end();
        return;
      }

      const reader = upstreamRes.body.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.byteLength > 0 && !res.writableEnded) {
            res.write(Buffer.from(value));
          }
        }
      } finally {
        reader.releaseLock();
      }

      if (!res.writableEnded) {
        res.end();
      }
    } catch (err) {
      if (err instanceof QueueAbortedError || requestAbort.signal.aborted) {
        if (!res.writableEnded) {
          res.end();
        }
        return;
      }

      const message =
        err instanceof QueueFullError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Upstream connection failed';
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify({ error: { message } })}\n\n`);
        res.end();
      }
    } finally {
      release?.();
    }
  });

  return router;
}
