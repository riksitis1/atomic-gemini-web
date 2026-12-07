import { useCallback, useEffect, useState } from 'react';
import type { ChatMessage, ChatSettings, Conversation } from '../types/chat';

const STORAGE_CONVERSATIONS_KEY = 'atomic_gemini_conversations_v1';
const STORAGE_ACTIVE_ID_KEY = 'atomic_gemini_active_id_v1';
const STORAGE_SETTINGS_KEY = 'atomic_gemini_settings_v1';

const DEFAULT_SETTINGS: ChatSettings = {
  systemPrompt:
    'You are a helpful, clear, and concise AI assistant running locally.',
  temperature: 0.7,
  thinkingEffort: 'medium',
  theme: 'dark'
};

function safeReadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function createConversation(initialTitle = 'New chat'): Conversation {
  return {
    id: crypto.randomUUID(),
    title: initialTitle,
    messages: [],
    updatedAt: Date.now()
  };
}

function deriveTitle(firstMessage: string): string {
  const cleaned = firstMessage.replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'New chat';
  return cleaned.length > 42 ? `${cleaned.slice(0, 42)}…` : cleaned;
}

export function useConversations() {
  const [conversations, setConversations] = useState<Conversation[]>(() => {
    const saved = safeReadJson<Conversation[]>(STORAGE_CONVERSATIONS_KEY, []);
    return Array.isArray(saved) && saved.length > 0 ? saved : [createConversation()];
  });

  const [activeId, setActiveId] = useState<string>(() => {
    const savedId = localStorage.getItem(STORAGE_ACTIVE_ID_KEY);
    return savedId ?? '';
  });

  const [settings, setSettings] = useState<ChatSettings>(() => {
    const saved = safeReadJson<Partial<ChatSettings>>(STORAGE_SETTINGS_KEY, {});
    return { ...DEFAULT_SETTINGS, ...saved };
  });

  // Ensure activeId always points to an existing conversation.
  const activeConversation =
    conversations.find((c) => c.id === activeId) ?? conversations[0];

  useEffect(() => {
    if (activeConversation && activeConversation.id !== activeId) {
      setActiveId(activeConversation.id);
    }
  }, [activeConversation, activeId]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_CONVERSATIONS_KEY, JSON.stringify(conversations));
    } catch {
      // Ignore storage quota errors gracefully.
    }
  }, [conversations]);

  useEffect(() => {
    if (activeConversation) {
      localStorage.setItem(STORAGE_ACTIVE_ID_KEY, activeConversation.id);
    }
  }, [activeConversation]);

  useEffect(() => {
    localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(settings));
    document.documentElement.classList.toggle('dark', settings.theme === 'dark');
    document.documentElement.classList.toggle('light', settings.theme === 'light');
  }, [settings]);

  const startNewChat = useCallback(() => {
    // Reuse an existing empty chat at the top instead of creating empty duplicates.
    const existingEmpty = conversations.find((c) => c.messages.length === 0);
    if (existingEmpty) {
      setActiveId(existingEmpty.id);
      return existingEmpty.id;
    }
    const fresh = createConversation();
    setConversations((prev) => [fresh, ...prev]);
    setActiveId(fresh.id);
    return fresh.id;
  }, [conversations]);

  const deleteConversation = useCallback(
    (id: string) => {
      setConversations((prev) => {
        const filtered = prev.filter((c) => c.id !== id);
        if (filtered.length === 0) {
          const fresh = createConversation();
          setActiveId(fresh.id);
          return [fresh];
        }
        if (activeId === id) {
          setActiveId(filtered[0].id);
        }
        return filtered;
      });
    },
    [activeId]
  );

  const renameConversation = useCallback((id: string, title: string) => {
    const trimmed = title.trim();
    if (!trimmed) return;
    setConversations((prev) =>
      prev.map((c) => (c.id === id ? { ...c, title: trimmed } : c))
    );
  }, []);

  const appendMessages = useCallback((convId: string, newMsgs: ChatMessage[]) => {
    setConversations((prev) =>
      prev.map((c) => {
        if (c.id !== convId) return c;
        const merged = [...c.messages, ...newMsgs];
        const firstUser = merged.find((m) => m.role === 'user');
        const nextTitle =
          c.title === 'New chat' && firstUser ? deriveTitle(firstUser.content) : c.title;
        return {
          ...c,
          title: nextTitle,
          messages: merged,
          updatedAt: Date.now()
        };
      })
    );
  }, []);

  const updateMessageContent = useCallback(
    (convId: string, msgId: string, content: string, isError = false) => {
      setConversations((prev) =>
        prev.map((c) => {
          if (c.id !== convId) return c;
          return {
            ...c,
            updatedAt: Date.now(),
            messages: c.messages.map((m) =>
              m.id === msgId ? { ...m, content, isError } : m
            )
          };
        })
      );
    },
    []
  );

  const truncateAfterMessage = useCallback((convId: string, msgId: string) => {
    setConversations((prev) =>
      prev.map((c) => {
        if (c.id !== convId) return c;
        const idx = c.messages.findIndex((m) => m.id === msgId);
        if (idx === -1) return c;
        return {
          ...c,
          messages: c.messages.slice(0, idx),
          updatedAt: Date.now()
        };
      })
    );
  }, []);

  return {
    conversations,
    activeConversation,
    setActiveId,
    settings,
    setSettings,
    startNewChat,
    deleteConversation,
    renameConversation,
    appendMessages,
    updateMessageContent,
    truncateAfterMessage
  };
}
