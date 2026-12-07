import {
  Download,
  LogOut,
  MessageSquare,
  Moon,
  Plus,
  Settings,
  Sun,
  Trash2,
  X
} from 'lucide-react';
import type { Conversation } from '../types/chat';

interface SidebarProps {
  conversations: Conversation[];
  activeId: string;
  isOpen: boolean;
  theme: 'dark' | 'light';
  authRequired: boolean;
  onSelect: (id: string) => void;
  onNewChat: () => void;
  onDelete: (id: string) => void;
  onToggleTheme: () => void;
  onOpenSettings: () => void;
  onLogout: () => void;
  onCloseMobile: () => void;
}

export function Sidebar({
  conversations,
  activeId,
  isOpen,
  theme,
  authRequired,
  onSelect,
  onNewChat,
  onDelete,
  onToggleTheme,
  onOpenSettings,
  onLogout,
  onCloseMobile
}: SidebarProps) {
  return (
    <>
      {isOpen && <div className="sidebar-backdrop" onClick={onCloseMobile} />}
      <aside className={`sidebar ${isOpen ? 'open' : 'collapsed'}`}>
        <div className="sidebar-top">
          <div className="sidebar-mobile-header">
            <span>Chats</span>
            <button
              type="button"
              className="icon-btn"
              onClick={onCloseMobile}
              aria-label="Close sidebar"
            >
              <X size={18} />
            </button>
          </div>

          <button type="button" className="new-chat-btn" onClick={onNewChat}>
            <Plus size={18} />
            <span>New chat</span>
          </button>
        </div>

        <div className="sidebar-section-label">Recent</div>
        <nav className="sidebar-list" aria-label="Chat history">
          {conversations.map((conv) => {
            const isActive = conv.id === activeId;
            return (
              <div
                key={conv.id}
                className={`sidebar-item ${isActive ? 'active' : ''}`}
                onClick={() => {
                  onSelect(conv.id);
                  onCloseMobile();
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelect(conv.id);
                    onCloseMobile();
                  }
                }}
              >
                <MessageSquare size={16} className="sidebar-item-icon" />
                <span className="sidebar-item-title">{conv.title}</span>
                <button
                  type="button"
                  className="sidebar-item-delete"
                  title="Delete chat"
                  aria-label={`Delete ${conv.title}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onDelete(conv.id);
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <a
            className="sidebar-footer-btn"
            href="https://github.com/riksitis1/atomic-gemini-web/releases/latest"
            target="_blank"
            rel="noopener noreferrer"
          >
            <Download size={16} />
            <span>Download Forge Code</span>
          </a>
          <button type="button" className="sidebar-footer-btn" onClick={onOpenSettings}>
            <Settings size={16} />
            <span>Model &amp; system prompt</span>
          </button>
          <button type="button" className="sidebar-footer-btn" onClick={onToggleTheme}>
            {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
            <span>{theme === 'dark' ? 'Light theme' : 'Dark theme'}</span>
          </button>
          {authRequired && (
            <button type="button" className="sidebar-footer-btn" onClick={onLogout}>
              <LogOut size={16} />
              <span>Lock session</span>
            </button>
          )}
        </div>
      </aside>
    </>
  );
}
