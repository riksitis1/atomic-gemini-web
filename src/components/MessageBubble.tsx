import { isValidElement, useState, type ReactNode } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  RotateCcw,
  Sparkles
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import remarkGfm from 'remark-gfm';
import type { ChatMessage, QueueState } from '../types/chat';
import { parseAssistantContent } from '../utils/parseThinking';
import { GeminiSparkle } from './GeminiSparkle';

interface MessageBubbleProps {
  message: ChatMessage;
  isStreamingThis: boolean;
  queueState?: QueueState | null;
  onRegenerate?: () => void;
}

function extractText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(extractText).join('');
  }
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return extractText(node.props.children);
  }
  return '';
}

function CodeBlockWrapper({ children }: { children?: ReactNode }) {
  const [copied, setCopied] = useState(false);

  let language = 'code';
  if (isValidElement<{ className?: string }>(children) && children.props.className) {
    const match = /language-([\w-]+)/.exec(children.props.className);
    if (match) language = match[1];
  }

  const handleCopy = async () => {
    const raw = extractText(children).replace(/\n$/, '');
    await navigator.clipboard.writeText(raw);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="code-block">
      <div className="code-block-header">
        <span className="code-block-lang">{language}</span>
        <button type="button" className="code-copy-btn" onClick={handleCopy}>
          {copied ? <Check size={14} /> : <Copy size={14} />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre>{children}</pre>
    </div>
  );
}

export function MessageBubble({
  message,
  isStreamingThis,
  queueState,
  onRegenerate
}: MessageBubbleProps) {
  const [copied, setCopied] = useState(false);
  const [showThinking, setShowThinking] = useState(false);

  if (message.role === 'user') {
    return (
      <div className="message-row user-row">
        <div className="user-pill">{message.content}</div>
      </div>
    );
  }

  const parsed = parseAssistantContent(message.content);
  const isQueued = isStreamingThis && queueState && queueState.position > 0 && !message.content;

  const handleCopyFull = async () => {
    await navigator.clipboard.writeText(parsed.answer || message.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="message-row assistant-row">
      <div className="assistant-avatar">
        <GeminiSparkle size={22} spinning={isStreamingThis && !message.content} />
      </div>

      <div className="assistant-body">
        {parsed.thinking && (
          <div className="thinking-box">
            <button
              type="button"
              className="thinking-toggle"
              onClick={() => setShowThinking((v) => !v)}
            >
              <Sparkles size={14} />
              <span>
                {parsed.isThinkingInProgress ? 'Thinking…' : 'Show thinking'}
              </span>
              {showThinking ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            </button>
            {(showThinking || (parsed.isThinkingInProgress && !parsed.answer)) && (
              <div className="thinking-content">{parsed.thinking}</div>
            )}
          </div>
        )}

        {message.isError ? (
          <div className="assistant-error">{message.content}</div>
        ) : parsed.answer ? (
          <div className="markdown-body">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              rehypePlugins={[rehypeHighlight]}
              components={{
                pre: ({ children }) => <CodeBlockWrapper>{children}</CodeBlockWrapper>
              }}
            >
              {parsed.answer}
            </ReactMarkdown>
          </div>
        ) : isQueued ? (
          <div className="queue-banner">
            <Clock size={15} className="queue-pulse" />
            <span>
              In queue &bull; <strong>Position #{queueState.position}</strong>
              {queueState.ahead > 0
                ? ` (${queueState.ahead} ${queueState.ahead === 1 ? 'person' : 'people'} ahead)`
                : ''}
            </span>
          </div>
        ) : isStreamingThis ? (
          <div className="typing-dots" aria-label="Generating response">
            <span />
            <span />
            <span />
          </div>
        ) : null}

        {!isStreamingThis && message.content && (
          <div className="assistant-actions">
            <button
              type="button"
              className="action-btn"
              onClick={handleCopyFull}
              title="Copy response"
            >
              {copied ? <Check size={15} /> : <Copy size={15} />}
            </button>
            {onRegenerate && (
              <button
                type="button"
                className="action-btn"
                onClick={onRegenerate}
                title="Regenerate response"
              >
                <RotateCcw size={15} />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
