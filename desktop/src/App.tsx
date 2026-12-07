import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  ArrowUp,
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  FolderOpen,
  Plug,
  Plus,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Square,
  Terminal,
  X,
  Zap
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import remarkGfm from 'remark-gfm';
import { FileTree } from './components/FileTree';
import { McpPanel } from './components/McpPanel';
import { SettingsDialog } from './components/SettingsDialog';
import type {
  AccessMode,
  AgentEvent,
  AgentMessage,
  AgentSettings,
  McpServerConfig,
  McpServerStatus,
  ThinkingEffort,
  ToolActivity
} from './types/forge';

const EFFORT_OPTIONS: Array<{ value: ThinkingEffort; label: string }> = [
  { value: 'off', label: 'Off' },
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Med' },
  { value: 'high', label: 'High' }
];

function ForgeLogo() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="2" y="2" width="20" height="20" rx="5" fill="#131929" stroke="#38bdf8" strokeWidth="1.5" />
      <path d="M9 8.5L5.5 12L9 15.5" stroke="#38bdf8" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M13 7.5L11 16.5" stroke="#818cf8" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M15 8.5L18.5 12L15 15.5" stroke="#38bdf8" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ToolCard({
  tool,
  onApprove
}: {
  tool: ToolActivity;
  onApprove: (id: string, approved: boolean) => void;
}) {
  const [open, setOpen] = useState(tool.status === 'awaiting_approval');

  return (
    <div className={`tool-card ${tool.status}`}>
      <button type="button" className="tool-card-header" onClick={() => setOpen((v) => !v)}>
        <div className="tool-card-left">
          <Terminal size={13} />
          <span className="tool-name">{tool.name}</span>
          <span className={`tool-badge ${tool.status}`}>
            {tool.status === 'awaiting_approval'
              ? 'Needs approval'
              : tool.status === 'running'
                ? 'Running…'
                : tool.status === 'error'
                  ? 'Error'
                  : 'Done'}
          </span>
        </div>
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
      </button>

      {tool.status === 'awaiting_approval' && (
        <div className="approval-bar">
          <span>Allow this action in Restricted Mode?</span>
          <div className="approval-btns">
            <button
              type="button"
              className="btn-deny"
              onClick={() => onApprove(tool.id, false)}
            >
              <X size={13} /> Deny
            </button>
            <button
              type="button"
              className="btn-approve"
              onClick={() => onApprove(tool.id, true)}
            >
              <Check size={13} /> Approve
            </button>
          </div>
        </div>
      )}

      {(open || tool.status === 'awaiting_approval') && (
        <div className="tool-card-body">
          <pre className="tool-json">{JSON.stringify(tool.args, null, 2)}</pre>
          {tool.output && <pre className="tool-output">{tool.output}</pre>}
        </div>
      )}
    </div>
  );
}

export default function App() {
  const [settings, setSettings] = useState<AgentSettings | null>(null);
  const [mcpStatuses, setMcpStatuses] = useState<McpServerStatus[]>([]);
  const [sidebarTab, setSidebarTab] = useState<'files' | 'mcp'>('files');
  const [messages, setMessages] = useState<AgentMessage[]>([]);
  const [input, setInput] = useState('');
  const [running, setRunning] = useState(false);
  const [queueInfo, setQueueInfo] = useState<{ position: number; ahead: number } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [previewFile, setPreviewFile] = useState<{ path: string; content: string } | null>(null);

  const activeMsgIdRef = useRef<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    void window.forgeApi.getSettings().then(setSettings);
    void window.forgeApi.listMcp().then((p) => setMcpStatuses(p.statuses));
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, running]);

  useEffect(() => {
    return window.forgeApi.onAgentEvent((ev: AgentEvent) => {
      const targetId = activeMsgIdRef.current;

      if (ev.type === 'queue') {
        setQueueInfo(ev.position > 0 ? { position: ev.position, ahead: ev.ahead } : null);
        return;
      }

      if (ev.type === 'done') {
        setQueueInfo(null);
        setRunning(false);
        activeMsgIdRef.current = null;
        return;
      }

      if (!targetId) return;

      setMessages((prev) =>
        prev.map((m) => {
          if (m.id !== targetId) return m;

          if (ev.type === 'delta') {
            setQueueInfo(null);
            return {
              ...m,
              content: m.content + (ev.content ?? ''),
              reasoning: (m.reasoning ?? '') + (ev.reasoning ?? '')
            };
          }

          if (ev.type === 'tool_call') {
            const nextTools: ToolActivity[] = [
              ...(m.tools ?? []),
              { id: ev.id, name: ev.name, args: ev.args, status: 'running' }
            ];
            return { ...m, tools: nextTools };
          }

          if (ev.type === 'approval_request') {
            const nextTools = (m.tools ?? []).map((t) =>
              t.id === ev.id ? { ...t, status: 'awaiting_approval' as const } : t
            );
            return { ...m, tools: nextTools };
          }

          if (ev.type === 'tool_result') {
            const nextTools = (m.tools ?? []).map((t) =>
              t.id === ev.id
                ? {
                    ...t,
                    status: ev.isError ? ('error' as const) : ('done' as const),
                    output: ev.output
                  }
                : t
            );
            return { ...m, tools: nextTools };
          }

          if (ev.type === 'error') {
            setQueueInfo(null);
            setRunning(false);
            activeMsgIdRef.current = null;
            return { ...m, content: ev.message, isError: true };
          }

          return m;
        })
      );
    });
  }, []);

  const updateSettings = async (next: AgentSettings) => {
    const saved = await window.forgeApi.saveSettings(next);
    setSettings(saved);
  };

  const handlePickWorkspace = async () => {
    if (!settings) return;
    const picked = await window.forgeApi.pickWorkspace();
    if (picked) {
      await updateSettings({ ...settings, workspaceDir: picked });
    }
  };

  const handleSelectFile = async (filePath: string) => {
    const content = await window.forgeApi.readWorkspaceFile(filePath);
    setPreviewFile({ path: filePath, content });
  };

  const handleSend = async () => {
    if (!settings || running) return;
    const trimmed = input.trim();
    if (!trimmed) return;

    const userMsg: AgentMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      content: trimmed
    };
    const assistantMsg: AgentMessage = {
      id: crypto.randomUUID(),
      role: 'assistant',
      content: '',
      reasoning: '',
      tools: []
    };

    const historyForAgent = [...messages, userMsg]
      .filter((m) => !m.isError && m.content)
      .map((m) => ({ role: m.role, content: m.content }));

    setInput('');
    activeMsgIdRef.current = assistantMsg.id;
    setRunning(true);
    setMessages((prev) => [...prev, userMsg, assistantMsg]);

    await window.forgeApi.runAgent(historyForAgent, settings);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  const handleSaveMcp = async (cfg: McpServerConfig) => {
    const res = await window.forgeApi.saveMcp(cfg);
    setMcpStatuses(res.statuses);
  };

  const handleRemoveMcp = async (id: string) => {
    const res = await window.forgeApi.removeMcp(id);
    setMcpStatuses(res.statuses);
  };

  const handleReconnectMcp = async (id: string) => {
    const res = await window.forgeApi.reconnectMcp(id);
    setMcpStatuses(res.statuses);
  };

  if (!settings) {
    return <div className="loading">Starting Forge Code…</div>;
  }

  const connectedMcpCount = mcpStatuses.filter((m) => m.connected).length;

  return (
    <div className="ide-shell">
      <header className="ide-topbar">
        <div className="ide-brand">
          <ForgeLogo />
          <span className="ide-title">Forge Code</span>
          <button
            type="button"
            className="workspace-btn"
            onClick={handlePickWorkspace}
            title={settings.workspaceDir}
          >
            <FolderOpen size={14} />
            <span>{settings.workspaceDir.split(/[\\/]/).filter(Boolean).pop() || 'Workspace'}</span>
          </button>
        </div>

        <div className="ide-controls">
          <div className="mode-toggle" role="group" aria-label="Access mode">
            <button
              type="button"
              className={`mode-btn ${settings.accessMode === 'restricted' ? 'active restricted' : ''}`}
              onClick={() => updateSettings({ ...settings, accessMode: 'restricted' as AccessMode })}
              title="Ask approval before writing files or running commands"
            >
              <ShieldAlert size={13} />
              <span>Restricted</span>
            </button>
            <button
              type="button"
              className={`mode-btn ${settings.accessMode === 'full' ? 'active full' : ''}`}
              onClick={() => updateSettings({ ...settings, accessMode: 'full' as AccessMode })}
              title="AI has full autonomous access to files, commands, and MCP tools"
            >
              <Zap size={13} />
              <span>Full Access</span>
            </button>
          </div>

          <button
            type="button"
            className="endpoint-pill"
            onClick={() => setSettingsOpen(true)}
            title="Configure AI endpoint"
          >
            <ShieldCheck size={13} />
            <span>
              {settings.endpointKind === 'render'
                ? 'Render'
                : settings.endpointKind === 'local'
                  ? 'Local :1337'
                  : 'Custom'}
            </span>
          </button>

          <button
            type="button"
            className="icon-btn-sm"
            onClick={() => {
              void window.forgeApi.stopAgent();
              setMessages([]);
              setRunning(false);
            }}
            title="New agent session"
          >
            <Plus size={16} />
          </button>

          <button
            type="button"
            className="icon-btn-sm"
            onClick={() => setSettingsOpen(true)}
            title="Settings"
          >
            <Settings size={16} />
          </button>
        </div>
      </header>

      <div className="ide-body">
        <aside className="ide-sidebar">
          <div className="sidebar-tabs">
            <button
              type="button"
              className={`tab-btn ${sidebarTab === 'files' ? 'active' : ''}`}
              onClick={() => setSidebarTab('files')}
            >
              Files
            </button>
            <button
              type="button"
              className={`tab-btn ${sidebarTab === 'mcp' ? 'active' : ''}`}
              onClick={() => setSidebarTab('mcp')}
            >
              <Plug size={12} />
              MCP {connectedMcpCount > 0 ? `(${connectedMcpCount})` : ''}
            </button>
          </div>

          {sidebarTab === 'files' ? (
            <FileTree rootDir={settings.workspaceDir} onSelectFile={handleSelectFile} />
          ) : (
            <McpPanel
              statuses={mcpStatuses}
              onSave={handleSaveMcp}
              onRemove={handleRemoveMcp}
              onReconnect={handleReconnectMcp}
            />
          )}
        </aside>

        <main className="ide-main">
          {previewFile && (
            <div className="file-preview">
              <div className="file-preview-bar">
                <span>{previewFile.path}</span>
                <button type="button" className="icon-btn-sm" onClick={() => setPreviewFile(null)}>
                  <X size={14} />
                </button>
              </div>
              <pre className="file-preview-code">{previewFile.content}</pre>
            </div>
          )}

          <div className="agent-scroll">
            {messages.length === 0 ? (
              <div className="agent-empty">
                <ForgeLogo />
                <h1>Forge Code</h1>
                <p>
                  {settings.accessMode === 'full'
                    ? 'Full Access mode active — autonomous file edits, PowerShell, and MCP tools.'
                    : 'Restricted mode active — read-only tools run automatically; edits & commands ask first.'}
                </p>
              </div>
            ) : (
              <div className="agent-messages">
                {messages.map((m) => (
                  <div key={m.id} className={`agent-msg ${m.role}`}>
                    {m.role === 'user' ? (
                      <div className="user-bubble">{m.content}</div>
                    ) : (
                      <div className="assistant-stack">
                        {m.reasoning && (
                          <details className="think-box">
                            <summary>Thinking</summary>
                            <pre>{m.reasoning}</pre>
                          </details>
                        )}

                        {m.tools && m.tools.length > 0 && (
                          <div className="tools-stack">
                            {m.tools.map((t) => (
                              <ToolCard
                                key={t.id}
                                tool={t}
                                onApprove={(id, ok) => window.forgeApi.approveTool(id, ok)}
                              />
                            ))}
                          </div>
                        )}

                        {running && activeMsgIdRef.current === m.id && queueInfo && queueInfo.position > 0 && !m.content && (
                          <div className="queue-chip">
                            <Clock size={14} />
                            <span>
                              In Render queue &bull; Position #{queueInfo.position} ({queueInfo.ahead} ahead)
                            </span>
                          </div>
                        )}

                        {m.isError ? (
                          <div className="error-box">{m.content}</div>
                        ) : m.content ? (
                          <div className="markdown-body">
                            <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight]}>
                              {m.content}
                            </ReactMarkdown>
                          </div>
                        ) : null}
                      </div>
                    )}
                  </div>
                ))}
                <div ref={bottomRef} />
              </div>
            )}
          </div>

          <div className="composer-wrap">
            <div className="composer-box">
              <textarea
                rows={2}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Ask Forge Code to build, edit, debug, or run commands..."
              />
              <div className="composer-footer">
                <div className="effort-pill">
                  <Brain size={13} />
                  <span>Thinking</span>
                  {EFFORT_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      className={`effort-opt ${settings.thinkingEffort === opt.value ? 'active' : ''}`}
                      onClick={() => updateSettings({ ...settings, thinkingEffort: opt.value })}
                      disabled={running}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {running ? (
                  <button
                    type="button"
                    className="send-btn stop"
                    onClick={() => window.forgeApi.stopAgent()}
                    title="Stop agent"
                  >
                    <Square size={14} fill="currentColor" />
                  </button>
                ) : (
                  <button
                    type="button"
                    className="send-btn"
                    onClick={() => void handleSend()}
                    disabled={!input.trim()}
                    title="Send"
                  >
                    <ArrowUp size={16} />
                  </button>
                )}
              </div>
            </div>
          </div>
        </main>
      </div>

      {settingsOpen && (
        <SettingsDialog
          settings={settings}
          onSave={updateSettings}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  );
}
