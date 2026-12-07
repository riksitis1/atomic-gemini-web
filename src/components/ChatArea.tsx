import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  AlertTriangle,
  ArrowUp,
  Brain,
  Menu,
  RefreshCw,
  Square,
  Users
} from 'lucide-react';
import type { Conversation, ModelStatus, QueueState, ThinkingEffort } from '../types/chat';
import { GeminiSparkle } from './GeminiSparkle';
import { MessageBubble } from './MessageBubble';

interface ChatAreaProps {
  conversation: Conversation;
  modelStatus: ModelStatus | null;
  checkingStatus: boolean;
  isStreaming: boolean;
  queueState: QueueState | null;
  thinkingEffort: ThinkingEffort;
  sidebarOpen: boolean;
  onChangeThinkingEffort: (effort: ThinkingEffort) => void;
  onToggleSidebar: () => void;
  onRefreshStatus: () => void;
  onSend: (prompt: string) => void;
  onStop: () => void;
  onRegenerate: (assistantMsgId: string) => void;
}

const STARTER_PROMPTS = [
  'Explain how Mixture-of-Experts models work in simple terms',
  'Write a clean TypeScript debounce hook with unit tests',
  'Brainstorm 5 unique weekend coding project ideas',
  'Help me debug or optimize a tricky piece of code'
];

const EFFORT_OPTIONS: Array<{ value: ThinkingEffort; label: string }> = [
  { value: 'off', label: 'Off' },
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Med' },
  { value: 'high', label: 'High' }
];

export function ChatArea({
  conversation,
  modelStatus,
  checkingStatus,
  isStreaming,
  queueState,
  thinkingEffort,
  sidebarOpen,
  onChangeThinkingEffort,
  onToggleSidebar,
  onRefreshStatus,
  onSend,
  onStop,
  onRegenerate
}: ChatAreaProps) {
  const [input, setInput] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [conversation.messages.length, isStreaming]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [input]);

  const submitPrompt = () => {
    const trimmed = input.trim();
    if (!trimmed || isStreaming) return;
    setInput('');
    onSend(trimmed);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submitPrompt();
    }
  };

  const isEmpty = conversation.messages.length === 0;
  const lastAssistantId = [...conversation.messages]
    .reverse()
    .find((m) => m.role === 'assistant')?.id;

  const modelLabel = modelStatus?.modelId ?? 'Local AI';
  const isOnline = modelStatus?.online ?? false;
  const supportsThinking = modelStatus?.supportsThinking ?? false;
  const waitingCount = modelStatus?.queue?.waiting ?? 0;
  const mismatchWarning =
    modelStatus?.online && !modelStatus.modelMatched && modelStatus.availableModels.length > 0;

  return (
    <main className="chat-main">
      <header className="chat-topbar">
        <div className="topbar-left">
          <button
            type="button"
            className="icon-btn"
            onClick={onToggleSidebar}
            aria-label={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
          >
            <Menu size={20} />
          </button>
          <div className="topbar-brand">
            <span className="topbar-title">Gemini</span>
            <span className="topbar-badge">Qwen 3.6 35B</span>
          </div>
        </div>

        <div className="topbar-right">
          {waitingCount > 0 && (
            <div className="queue-pill" title="Users waiting in queue">
              <Users size={13} />
              <span>{waitingCount} in queue</span>
            </div>
          )}

          <button
            type="button"
            className={`status-pill ${isOnline ? 'online' : 'offline'}`}
            onClick={onRefreshStatus}
            title={
              isOnline
                ? `Connected (${modelLabel})`
                : (modelStatus?.error ?? 'Local PC AI offline — click to retry')
            }
          >
            <span className="status-dot" />
            <span className="status-model">{isOnline ? 'Online' : 'Offline'}</span>
            <RefreshCw size={12} className={checkingStatus ? 'spin' : undefined} />
          </button>
        </div>
      </header>

      {mismatchWarning && (
        <div className="mismatch-banner">
          <AlertTriangle size={15} />
          <span>
            Model <code>{modelStatus.modelId}</code> was not found in <code>/v1/models</code>.
            Loaded: <code>{modelStatus.availableModels.join(', ')}</code>.
          </span>
        </div>
      )}

      <div className="chat-scroll">
        {isEmpty ? (
          <div className="welcome-wrap">
            <div className="welcome-hero">
              <GeminiSparkle size={44} />
              <h1 className="welcome-heading">Hello! How can I help today?</h1>
              <p className="welcome-sub">
                Hosted locally on PC &bull; <span>{modelLabel}</span>
              </p>
            </div>

            <div className="starter-grid">
              {STARTER_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  className="starter-card"
                  onClick={() => onSend(prompt)}
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="messages-container">
            {conversation.messages.map((msg) => {
              const isLast = msg.id === lastAssistantId;
              return (
                <MessageBubble
                  key={msg.id}
                  message={msg}
                  isStreamingThis={isStreaming && isLast}
                  queueState={isLast ? queueState : null}
                  onRegenerate={isLast ? () => onRegenerate(msg.id) : undefined}
                />
              );
            })}
            <div ref={bottomRef} />
          </div>
        )}
      </div>

      <div className="composer-region">
        <div className="composer-pill">
          <textarea
            ref={textareaRef}
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Ask Gemini"
            aria-label="Prompt input"
          />

          <div className="composer-bottom">
            <div className="composer-tools">
              {supportsThinking && (
                <div className="thinking-effort-bar" role="group" aria-label="Thinking effort">
                  <Brain size={14} className="thinking-effort-icon" />
                  <span className="thinking-effort-label">Thinking</span>
                  <div className="effort-segments">
                    {EFFORT_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        className={`effort-btn ${thinkingEffort === opt.value ? 'active' : ''}`}
                        onClick={() => onChangeThinkingEffort(opt.value)}
                        disabled={isStreaming}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="composer-actions">
              {isStreaming ? (
                <button
                  type="button"
                  className="send-btn stop"
                  onClick={onStop}
                  aria-label="Stop generating"
                  title="Stop generating"
                >
                  <Square size={15} fill="currentColor" />
                </button>
              ) : (
                <button
                  type="button"
                  className="send-btn"
                  onClick={submitPrompt}
                  disabled={!input.trim()}
                  aria-label="Send message"
                  title="Send message"
                >
                  <ArrowUp size={18} />
                </button>
              )}
            </div>
          </div>
        </div>
        <p className="composer-footnote">
          Powered by local PC AI &bull; Chats are saved privately in your browser
        </p>
      </div>
    </main>
  );
}
