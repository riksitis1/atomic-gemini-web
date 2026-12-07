import { contextBridge, ipcRenderer } from 'electron';
import type { AgentEvent, AgentSettings, ChatTurnInput } from './agent';
import type { McpServerConfig, McpServerStatus } from './mcp';

export interface WorkspaceEntry {
  name: string;
  path: string;
  isDirectory: boolean;
}

export interface McpListPayload {
  configs: McpServerConfig[];
  statuses: McpServerStatus[];
}

const forgeApi = {
  getSettings: (): Promise<AgentSettings> => ipcRenderer.invoke('settings:get'),
  saveSettings: (next: AgentSettings): Promise<AgentSettings> =>
    ipcRenderer.invoke('settings:save', next),

  pickWorkspace: (): Promise<string | null> => ipcRenderer.invoke('workspace:pick'),
  listWorkspace: (dirPath: string): Promise<WorkspaceEntry[]> =>
    ipcRenderer.invoke('workspace:list', dirPath),
  readWorkspaceFile: (filePath: string): Promise<string> =>
    ipcRenderer.invoke('workspace:read', filePath),

  listMcp: (): Promise<McpListPayload> => ipcRenderer.invoke('mcp:list'),
  saveMcp: (cfg: McpServerConfig): Promise<McpListPayload> =>
    ipcRenderer.invoke('mcp:save', cfg),
  removeMcp: (id: string): Promise<McpListPayload> =>
    ipcRenderer.invoke('mcp:remove', id),
  reconnectMcp: (id: string): Promise<McpListPayload> =>
    ipcRenderer.invoke('mcp:reconnect', id),

  runAgent: (history: ChatTurnInput[], settings: AgentSettings): Promise<void> =>
    ipcRenderer.invoke('agent:run', { history, settings }),
  stopAgent: (): Promise<void> => ipcRenderer.invoke('agent:stop'),
  approveTool: (id: string, approved: boolean): Promise<void> =>
    ipcRenderer.invoke('agent:approve', { id, approved }),

  onAgentEvent: (listener: (ev: AgentEvent) => void): (() => void) => {
    const wrapped = (_event: unknown, payload: AgentEvent) => listener(payload);
    ipcRenderer.on('agent:event', wrapped);
    return () => ipcRenderer.removeListener('agent:event', wrapped);
  }
};

contextBridge.exposeInMainWorld('forgeApi', forgeApi);
