import type { McpManager } from './mcp';
import {
  BUILTIN_TOOLS,
  executeBuiltinTool,
  isReadOnlyTool
} from './tools';

export type AccessMode = 'restricted' | 'full';
export type EndpointKind = 'render' | 'local' | 'custom';
export type ThinkingEffort = 'off' | 'low' | 'medium' | 'high';

export interface AgentSettings {
  accessMode: AccessMode;
  endpointKind: EndpointKind;
  renderUrl: string;
  customUrl: string;
  customModel: string;
  apiKey: string;
  thinkingEffort: ThinkingEffort;
  workspaceDir: string;
}

export interface ChatTurnInput {
  role: 'user' | 'assistant';
  content: string;
}

export type AgentEvent =
  | { type: 'queue'; position: number; ahead: number }
  | { type: 'delta'; content?: string; reasoning?: string }
  | { type: 'tool_call'; id: string; name: string; args: Record<string, unknown> }
  | { type: 'approval_request'; id: string; name: string; args: Record<string, unknown> }
  | { type: 'tool_result'; id: string; name: string; output: string; isError?: boolean }
  | { type: 'done' }
  | { type: 'error'; message: string };

interface RawToolCallDelta {
  index?: number;
  id?: string;
  function?: {
    name?: string;
    arguments?: string;
  };
}

interface RawSseChunk {
  choices?: Array<{
    delta?: {
      content?: string;
      reasoning_content?: string;
      reasoning?: string;
      tool_calls?: RawToolCallDelta[];
    };
  }>;
  error?: { message?: string };
}

interface PendingApproval {
  resolve: (approved: boolean) => void;
}

const DEFAULT_SYSTEM_PROMPT = `You are Forge Code, an expert AI coding agent running on the user's Windows computer.
You have built-in tools to inspect directories, read/write/edit/delete files, search code, and run PowerShell commands, plus any connected MCP server tools.
Work step-by-step: inspect relevant files before editing, make clean edits, verify your work with tests or build commands, and give concise, accurate summaries of what you actually changed and observed.`;

export class AgentRunner {
  private abortController: AbortController | null = null;
  private readonly pendingApprovals = new Map<string, PendingApproval>();

  resolveApproval(callId: string, approved: boolean): void {
    const pending = this.pendingApprovals.get(callId);
    if (pending) {
      this.pendingApprovals.delete(callId);
      pending.resolve(approved);
    }
  }

  stop(): void {
    this.abortController?.abort();
    this.abortController = null;
    for (const [id, pending] of this.pendingApprovals.entries()) {
      this.pendingApprovals.delete(id);
      pending.resolve(false);
    }
  }

  private requestApproval(
    id: string,
    name: string,
    args: Record<string, unknown>,
    emit: (ev: AgentEvent) => void,
    signal: AbortSignal
  ): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      if (signal.aborted) {
        resolve(false);
        return;
      }
      const onAbort = () => {
        this.pendingApprovals.delete(id);
        resolve(false);
      };
      signal.addEventListener('abort', onAbort, { once: true });
      this.pendingApprovals.set(id, {
        resolve: (approved) => {
          signal.removeEventListener('abort', onAbort);
          resolve(approved);
        }
      });
      emit({ type: 'approval_request', id, name, args });
    });
  }

  private resolveTargetEndpoint(settings: AgentSettings): {
    url: string;
    model?: string;
    headers: Record<string, string>;
  } {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (settings.endpointKind === 'local') {
      return {
        url: 'http://127.0.0.1:1337/v1/chat/completions',
        model: 'huihui-qwen3.6-35b-a3b-claude-4.7-opus',
        headers
      };
    }
    if (settings.endpointKind === 'custom') {
      const base = settings.customUrl.trim().replace(/\/+$/, '');
      const url = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
      if (settings.apiKey.trim()) {
        headers.Authorization = `Bearer ${settings.apiKey.trim()}`;
      }
      return {
        url,
        model: settings.customModel.trim() || undefined,
        headers
      };
    }
    const renderBase = settings.renderUrl.trim().replace(/\/+$/, '');
    return {
      url: `${renderBase}/api/chat`,
      headers
    };
  }

  async run(
    history: ChatTurnInput[],
    settings: AgentSettings,
    mcp: McpManager,
    emit: (ev: AgentEvent) => void
  ): Promise<void> {
    this.stop();
    const controller = new AbortController();
    this.abortController = controller;

    const allTools = [...BUILTIN_TOOLS, ...mcp.getToolDefinitions()];
    const endpoint = this.resolveTargetEndpoint(settings);

    const messages: Array<Record<string, unknown>> = [
      {
        role: 'system',
        content: `${DEFAULT_SYSTEM_PROMPT}\n\nCurrent workspace directory: ${settings.workspaceDir || process.cwd()}\nCurrent access mode: ${settings.accessMode}`
      },
      ...history.map((m) => ({ role: m.role, content: m.content }))
    ];

    try {
      for (let step = 0; step < 25; step++) {
        if (controller.signal.aborted) break;

        const body: Record<string, unknown> = {
          messages,
          stream: true,
          temperature: 0.3,
          max_tokens: 4096,
          tools: allTools,
          tool_choice: 'auto'
        };
        if (endpoint.model) {
          body.model = endpoint.model;
        }
        if (settings.endpointKind === 'render') {
          body.thinkingEffort = settings.thinkingEffort;
        } else {
          body.reasoning_effort =
            settings.thinkingEffort === 'off' ? 'none' : settings.thinkingEffort;
          body.chat_template_kwargs = {
            enable_thinking: settings.thinkingEffort !== 'off'
          };
        }

        const res = await fetch(endpoint.url, {
          method: 'POST',
          headers: endpoint.headers,
          body: JSON.stringify(body),
          signal: controller.signal
        });

        if (!res.ok) {
          const text = await res.text().catch(() => '');
          emit({
            type: 'error',
            message: `HTTP ${res.status} from ${endpoint.url}${text ? `: ${text.slice(0, 260)}` : ''}`
          });
          return;
        }
        if (!res.body) {
          emit({ type: 'error', message: 'Empty response stream from model.' });
          return;
        }

        let assistantText = '';
        const toolCallsMap = new Map<
          number,
          { id: string; name: string; argumentsText: string }
        >();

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
                const q = JSON.parse(dataStr) as { position: number; ahead: number };
                emit({ type: 'queue', position: q.position, ahead: q.ahead });
              } catch {}
              continue;
            }

            let parsed: RawSseChunk;
            try {
              parsed = JSON.parse(dataStr) as RawSseChunk;
            } catch {
              continue;
            }

            if (parsed.error?.message) {
              emit({ type: 'error', message: parsed.error.message });
              return;
            }

            const delta = parsed.choices?.[0]?.delta;
            if (!delta) continue;

            const rDelta = delta.reasoning_content ?? delta.reasoning;
            if (typeof rDelta === 'string' && rDelta.length > 0) {
              emit({ type: 'delta', reasoning: rDelta });
            }

            if (typeof delta.content === 'string' && delta.content.length > 0) {
              assistantText += delta.content;
              emit({ type: 'delta', content: delta.content });
            }

            if (Array.isArray(delta.tool_calls)) {
              for (const tc of delta.tool_calls) {
                const idx = tc.index ?? 0;
                const existing = toolCallsMap.get(idx) ?? {
                  id: tc.id || `call_${step}_${idx}`,
                  name: '',
                  argumentsText: ''
                };
                if (tc.id) existing.id = tc.id;
                if (tc.function?.name) existing.name += tc.function.name;
                if (tc.function?.arguments) existing.argumentsText += tc.function.arguments;
                toolCallsMap.set(idx, existing);
              }
            }
          }
        }

        const collectedCalls = [...toolCallsMap.entries()]
          .sort((a, b) => a[0] - b[0])
          .map(([, val]) => val)
          .filter((tc) => tc.name.length > 0);

        if (collectedCalls.length === 0) {
          emit({ type: 'done' });
          return;
        }

        messages.push({
          role: 'assistant',
          content: assistantText || null,
          tool_calls: collectedCalls.map((tc) => ({
            id: tc.id,
            type: 'function',
            function: { name: tc.name, arguments: tc.argumentsText || '{}' }
          }))
        });

        for (const tc of collectedCalls) {
          if (controller.signal.aborted) break;

          let parsedArgs: Record<string, unknown> = {};
          try {
            parsedArgs = JSON.parse(tc.argumentsText || '{}') as Record<string, unknown>;
          } catch {
            parsedArgs = { raw: tc.argumentsText };
          }

          emit({ type: 'tool_call', id: tc.id, name: tc.name, args: parsedArgs });

          const needsApproval =
            settings.accessMode === 'restricted' && !isReadOnlyTool(tc.name);

          if (needsApproval) {
            const approved = await this.requestApproval(
              tc.id,
              tc.name,
              parsedArgs,
              emit,
              controller.signal
            );
            if (!approved) {
              const deniedText = 'Action denied by user in Restricted Mode.';
              emit({
                type: 'tool_result',
                id: tc.id,
                name: tc.name,
                output: deniedText,
                isError: true
              });
              messages.push({
                role: 'tool',
                tool_call_id: tc.id,
                content: deniedText
              });
              continue;
            }
          }

          try {
            const output = mcp.isMcpTool(tc.name)
              ? await mcp.callTool(tc.name, parsedArgs)
              : await executeBuiltinTool(
                  tc.name,
                  parsedArgs,
                  settings.workspaceDir,
                  controller.signal
                );
            emit({ type: 'tool_result', id: tc.id, name: tc.name, output });
            messages.push({
              role: 'tool',
              tool_call_id: tc.id,
              content: output
            });
          } catch (err) {
            const errMsg = err instanceof Error ? err.message : 'Tool execution failed';
            emit({
              type: 'tool_result',
              id: tc.id,
              name: tc.name,
              output: errMsg,
              isError: true
            });
            messages.push({
              role: 'tool',
              tool_call_id: tc.id,
              content: `Error: ${errMsg}`
            });
          }
        }
      }

      emit({ type: 'done' });
    } catch (err) {
      if (controller.signal.aborted) {
        emit({ type: 'done' });
        return;
      }
      emit({
        type: 'error',
        message: err instanceof Error ? err.message : 'Agent request failed'
      });
    } finally {
      if (this.abortController === controller) {
        this.abortController = null;
      }
    }
  }
}
