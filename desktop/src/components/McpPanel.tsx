import { useState, type FormEvent } from 'react';
import { Plug, Plus, RefreshCw, Trash2 } from 'lucide-react';
import type { McpServerConfig, McpServerStatus } from '../types/forge';

interface McpPanelProps {
  statuses: McpServerStatus[];
  onSave: (cfg: McpServerConfig) => Promise<void>;
  onRemove: (id: string) => Promise<void>;
  onReconnect: (id: string) => Promise<void>;
}

export function McpPanel({ statuses, onSave, onRemove, onReconnect }: McpPanelProps) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [transport, setTransport] = useState<'stdio' | 'sse'>('stdio');
  const [command, setCommand] = useState('npx');
  const [argsText, setArgsText] = useState('-y @modelcontextprotocol/server-filesystem .');
  const [url, setUrl] = useState('');

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const cfg: McpServerConfig = {
      id: crypto.randomUUID(),
      name: name.trim(),
      transport,
      enabled: true,
      ...(transport === 'stdio'
        ? {
            command: command.trim(),
            args: argsText.trim().split(/\s+/).filter(Boolean)
          }
        : { url: url.trim() })
    };
    await onSave(cfg);
    setName('');
    setAdding(false);
  };

  return (
    <div className="sidebar-pane">
      <div className="pane-header">
        <span className="pane-title">MCP Servers</span>
        <button
          type="button"
          className="icon-btn-sm"
          onClick={() => setAdding((v) => !v)}
          title="Add MCP server"
        >
          <Plus size={14} />
        </button>
      </div>

      {adding && (
        <form className="mcp-form" onSubmit={handleAdd}>
          <input
            type="text"
            placeholder="Server name (e.g. filesystem)"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
          <select
            value={transport}
            onChange={(e) => setTransport(e.target.value as 'stdio' | 'sse')}
          >
            <option value="stdio">stdio (local command)</option>
            <option value="sse">SSE (remote URL)</option>
          </select>
          {transport === 'stdio' ? (
            <>
              <input
                type="text"
                placeholder="Command (e.g. npx)"
                value={command}
                onChange={(e) => setCommand(e.target.value)}
                required
              />
              <input
                type="text"
                placeholder="Args (space-separated)"
                value={argsText}
                onChange={(e) => setArgsText(e.target.value)}
              />
            </>
          ) : (
            <input
              type="url"
              placeholder="http://localhost:8080/sse"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              required
            />
          )}
          <div className="mcp-form-actions">
            <button type="button" className="btn-ghost" onClick={() => setAdding(false)}>
              Cancel
            </button>
            <button type="submit" className="btn-accent">
              Connect
            </button>
          </div>
        </form>
      )}

      <div className="mcp-list">
        {statuses.length === 0 ? (
          <p className="mcp-empty">
            No MCP servers added yet. Click <strong>+</strong> to connect any stdio or SSE MCP tool server.
          </p>
        ) : (
          statuses.map((s) => (
            <div key={s.id} className="mcp-card">
              <div className="mcp-card-top">
                <div className="mcp-card-name">
                  <span className={`dot ${s.connected ? 'on' : 'off'}`} />
                  <Plug size={13} />
                  <span>{s.name}</span>
                </div>
                <div className="mcp-card-btns">
                  <button
                    type="button"
                    className="icon-btn-sm"
                    onClick={() => onReconnect(s.id)}
                    title="Reconnect"
                  >
                    <RefreshCw size={12} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn-sm danger"
                    onClick={() => onRemove(s.id)}
                    title="Remove"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
              <div className="mcp-card-meta">
                {s.connected
                  ? `${s.tools.length} tool${s.tools.length === 1 ? '' : 's'} ready`
                  : (s.error ?? 'Disconnected')}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
