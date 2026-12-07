import { useCallback, useRef, useState } from 'react';
import type { ChatMessage, QueueState, ThinkingEffort } from '../types/chat';

interface StreamOptions {
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  temperature: number;
  thinkingEffort?: ThinkingEffort;
  onToken: (fullContent: string) => void;
  onError: (message: string) => void;
  onUnauthorized: () => void;
}

interface SseDelta {
  content?: string;
  reasoning_content?: string;
  reasoning?: string;
}

interface SseChunk {
  choices?: Array<{ delta?: SseDelta }>;
  error?: { message?: string };
}

export function useChatStream() {
  const [isStreaming, setIsStreaming] = useState(false);
  const [queueState, setQueueState] = useState<QueueState | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const stopStreaming = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setQueueState(null);
    setIsStreaming(false);
  }, []);

  const streamCompletion = useCallback(
    async ({
      messages,
      temperature,
      thinkingEffort,
      onToken,
      onError,
      onUnauthorized
    }: StreamOptions): Promise<void> => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setIsStreaming(true);
      setQueueState(null);

      let reasoningBuffer = '';
      let contentBuffer = '';

      const emitCombined = () => {
        if (reasoningBuffer) {
          const closedTag = contentBuffer ? '</think>\n\n' : '';
          onToken(`<think>${reasoningBuffer}${closedTag}${contentBuffer}`);
        } else {
          onToken(contentBuffer);
        }
      };

      try {
        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ messages, temperature, thinkingEffort }),
          signal: controller.signal
        });

        if (res.status === 401) {
          onUnauthorized();
          return;
        }

        if (!res.ok) {
          const payload = (await res.json().catch(() => null)) as
            | { error?: string; details?: string }
            | null;
          const msg = payload?.details
            ? `${payload.error}: ${payload.details}`
            : (payload?.error ?? `Request failed with HTTP ${res.status}`);
          onError(msg);
          return;
        }

        if (!res.body) {
          onError('Server returned an empty stream.');
          return;
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let lineBuffer = '';
        let currentEvent = 'message';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          lineBuffer += decoder.decode(value, { stream: true });
          const lines = lineBuffer.split(/\r?\n/);
          lineBuffer = lines.pop() ?? '';

          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line) {
              currentEvent = 'message';
              continue;
            }

            if (line.startsWith('event:')) {
              currentEvent = line.slice(6).trim();
              continue;
            }

            if (!line.startsWith('data:')) continue;

            const dataStr = line.slice(5).trim();
            if (dataStr === '[DONE]') continue;

            if (currentEvent === 'queue') {
              try {
                const q = JSON.parse(dataStr) as QueueState;
                setQueueState(q.position > 0 ? q : null);
              } catch {
                // Ignore malformed queue event.
              }
              continue;
            }

            let parsed: SseChunk;
            try {
              parsed = JSON.parse(dataStr) as SseChunk;
            } catch {
              continue;
            }

            if (parsed.error?.message) {
              onError(parsed.error.message);
              return;
            }

            const delta = parsed.choices?.[0]?.delta;
            if (!delta) continue;

            const rDelta = delta.reasoning_content ?? delta.reasoning;
            if (typeof rDelta === 'string' && rDelta.length > 0) {
              setQueueState(null);
              reasoningBuffer += rDelta;
              emitCombined();
            }

            if (typeof delta.content === 'string' && delta.content.length > 0) {
              setQueueState(null);
              contentBuffer += delta.content;
              emitCombined();
            }
          }
        }
      } catch (err) {
        if (controller.signal.aborted) {
          return;
        }
        onError(err instanceof Error ? err.message : 'Network error while streaming');
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          setQueueState(null);
          setIsStreaming(false);
        }
      }
    },
    []
  );

  return {
    isStreaming,
    queueState,
    streamCompletion,
    stopStreaming
  };
}

export function buildUpstreamMessages(
  history: ChatMessage[],
  systemPrompt: string
): Array<{ role: 'system' | 'user' | 'assistant'; content: string }> {
  const result: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [];
  const trimmedSys = systemPrompt.trim();
  if (trimmedSys) {
    result.push({ role: 'system', content: trimmedSys });
  }
  for (const msg of history) {
    if (msg.isError || !msg.content) continue;
    result.push({ role: msg.role, content: msg.content });
  }
  return result;
}
