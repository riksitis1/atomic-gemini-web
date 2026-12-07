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

export interface WorkspaceEntry {
  name: string;
  path: string;
  isDirectory: boolean;
}

export interface McpServerConfig {
  id: string;
  name: string;
  transport: 'stdio' | 'sse';
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  enabled: boolean;
}

export interface McpServerStatus {
  id: string;
  name: string;
  transport: 'stdio' | 'sse';
  enabled: boolean;
  connected: boolean;
  tools: string[];
  error?: string;
}

export type AgentEvent =
  | { type: 'queue'; position: number; ahead: number }
  | { type: 'delta'; content?: string; reasoning?: string }
  | { type: 'tool_call'; id: string; name: string; args: Record<string, unknown> }
  | { type: 'approval_request'; id: string; name: string; args: Record<string, unknown> }
  | { type: 'tool_result'; id: string; name: string; output: string; isError?: boolean }
  | { type: 'done' }
  | { type: 'error'; message: string };

export interface ToolActivity {
  id: string;
  name: string;
  args: Record<string, unknown>;
  status: 'running' | 'awaiting_approval' | 'done' | 'error';
  output?: string;
}

export interface AgentMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  reasoning?: string;
  tools?: ToolActivity[];
  isError?: boolean;
}

declare global {
  interface Window {
    forgeApi: {
      getSettings: () => Promise<AgentSettings>;
      saveSettings: (next: AgentSettings) => Promise<AgentSettings>;
      pickWorkspace: () => Promise<string | null>;
      listWorkspace: (dirPath: string) => Promise<WorkspaceEntry[]>;
      readWorkspaceFile: (filePath: string) => Promise<string>;
      listMcp: () => Promise<{ configs: McpServerConfig[]; statuses: McpServerStatus[] }>;
      saveMcp: (cfg: McpServerConfig) => Promise<{ configs: McpServerConfig[]; statuses: McpServerStatus[] }>;
      removeMcp: (id: string) => Promise<{ configs: McpServerConfig[]; statuses: McpServerStatus[] }>;
      reconnectMcp: (id: string) => Promise<{ configs: McpServerConfig[]; statuses: McpServerStatus[] }>;
      runAgent: (history: Array<{ role: 'user' | 'assistant'; content: string }>, settings: AgentSettings) => Promise<void>;
      stopAgent: () => Promise<void>;
      approveTool: (id: string, approved: boolean) => Promise<void>;
      onAgentEvent: (listener: (ev: AgentEvent) => void) => () => void;
    };
  }
}
