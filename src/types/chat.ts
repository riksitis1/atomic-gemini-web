export type Role = 'user' | 'assistant';

export type ThinkingEffort = 'off' | 'low' | 'medium' | 'high';

export interface ChatMessage {
  id: string;
  role: Role;
  content: string;
  createdAt: number;
  isError?: boolean;
}

export interface Conversation {
  id: string;
  title: string;
  messages: ChatMessage[];
  updatedAt: number;
}

export interface ChatSettings {
  systemPrompt: string;
  temperature: number;
  thinkingEffort: ThinkingEffort;
  theme: 'dark' | 'light';
}

export interface QueueStats {
  active: number;
  waiting: number;
  total: number;
  maxWaiting: number;
}

export interface QueueState {
  position: number;
  ahead: number;
  waiting: number;
}

export interface ModelStatus {
  online: boolean;
  modelId: string;
  modelMatched: boolean;
  supportsThinking: boolean;
  availableModels: string[];
  queue?: QueueStats;
  error?: string;
}
