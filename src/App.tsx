import { useCallback, useEffect, useState } from 'react';
import { ChatArea } from './components/ChatArea';
import { LoginScreen } from './components/LoginScreen';
import { SettingsModal } from './components/SettingsModal';
import { Sidebar } from './components/Sidebar';
import { buildUpstreamMessages, useChatStream } from './hooks/useChatStream';
import { useConversations } from './hooks/useConversations';
import type { ChatMessage, ModelStatus } from './types/chat';

export default function App() {
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [authRequired, setAuthRequired] = useState(false);
  const [modelStatus, setModelStatus] = useState<ModelStatus | null>(null);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(() => window.innerWidth >= 860);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const {
    conversations,
    activeConversation,
    setActiveId,
    settings,
    setSettings,
    startNewChat,
    deleteConversation,
    appendMessages,
    updateMessageContent,
    truncateAfterMessage
  } = useConversations();

  const { isStreaming, queueState, streamCompletion, stopStreaming } = useChatStream();

  const refreshModelStatus = useCallback(async () => {
    setCheckingStatus(true);
    try {
      const res = await fetch('/api/model/status');
      if (res.status === 401) {
        setAuthenticated(false);
        return;
      }
      if (res.ok) {
        const data = (await res.json()) as ModelStatus;
        setModelStatus(data);
      }
    } catch {
      setModelStatus((prev) => ({
        online: false,
        modelId: prev?.modelId ?? 'Local AI',
        modelMatched: false,
        supportsThinking: prev?.supportsThinking ?? false,
        availableModels: [],
        error: 'Unable to reach Render backend'
      }));
    } finally {
      setCheckingStatus(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch('/api/auth/status')
      .then((res) => res.json())
      .then((data: { authenticated?: boolean; authRequired?: boolean }) => {
        if (active) {
          setAuthRequired(Boolean(data.authRequired));
          setAuthenticated(Boolean(data.authenticated));
        }
      })
      .catch(() => {
        if (active) setAuthenticated(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!authenticated) return;
    void refreshModelStatus();
    const timer = window.setInterval(() => {
      if (!document.hidden) {
        void refreshModelStatus();
      }
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [authenticated, refreshModelStatus]);

  const runCompletion = useCallback(
    async (convId: string, historyForUpstream: ChatMessage[], assistantMsgId: string) => {
      await streamCompletion({
        messages: buildUpstreamMessages(historyForUpstream, settings.systemPrompt),
        temperature: settings.temperature,
        thinkingEffort: modelStatus?.supportsThinking ? settings.thinkingEffort : undefined,
        onToken: (fullText) => updateMessageContent(convId, assistantMsgId, fullText, false),
        onError: (errMsg) => updateMessageContent(convId, assistantMsgId, errMsg, true),
        onUnauthorized: () => setAuthenticated(false)
      });
    },
    [
      modelStatus?.supportsThinking,
      settings.systemPrompt,
      settings.temperature,
      settings.thinkingEffort,
      streamCompletion,
      updateMessageContent
    ]
  );

  const handleSend = useCallback(
    async (prompt: string) => {
      if (!activeConversation) return;
      const convId = activeConversation.id;

      const userMsg: ChatMessage = {
        id: crypto.randomUUID(),
        role: 'user',
        content: prompt,
        createdAt: Date.now()
      };
      const assistantMsg: ChatMessage = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: '',
        createdAt: Date.now() + 1
      };

      const nextHistory = [...activeConversation.messages, userMsg];
      appendMessages(convId, [userMsg, assistantMsg]);
      await runCompletion(convId, nextHistory, assistantMsg.id);
    },
    [activeConversation, appendMessages, runCompletion]
  );

  const handleRegenerate = useCallback(
    async (assistantMsgId: string) => {
      if (!activeConversation || isStreaming) return;
      const convId = activeConversation.id;
      const idx = activeConversation.messages.findIndex((m) => m.id === assistantMsgId);
      if (idx === -1) return;

      const historyBefore = activeConversation.messages.slice(0, idx);
      truncateAfterMessage(convId, assistantMsgId);

      const freshAssistant: ChatMessage = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: '',
        createdAt: Date.now()
      };
      appendMessages(convId, [freshAssistant]);
      await runCompletion(convId, historyBefore, freshAssistant.id);
    },
    [
      activeConversation,
      appendMessages,
      isStreaming,
      runCompletion,
      truncateAfterMessage
    ]
  );

  const handleLogout = async () => {
    stopStreaming();
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
    setAuthenticated(false);
  };

  if (authenticated === null) {
    return <div className="loading-screen">Connecting…</div>;
  }

  if (!authenticated && authRequired) {
    return <LoginScreen onSuccess={() => setAuthenticated(true)} />;
  }

  return (
    <div className="app-shell">
      <Sidebar
        conversations={conversations}
        activeId={activeConversation?.id ?? ''}
        isOpen={sidebarOpen}
        theme={settings.theme}
        authRequired={authRequired}
        onSelect={setActiveId}
        onNewChat={() => {
          stopStreaming();
          startNewChat();
        }}
        onDelete={deleteConversation}
        onToggleTheme={() =>
          setSettings((prev) => ({
            ...prev,
            theme: prev.theme === 'dark' ? 'light' : 'dark'
          }))
        }
        onOpenSettings={() => setSettingsOpen(true)}
        onLogout={handleLogout}
        onCloseMobile={() => {
          if (window.innerWidth < 860) setSidebarOpen(false);
        }}
      />

      {activeConversation && (
        <ChatArea
          conversation={activeConversation}
          modelStatus={modelStatus}
          checkingStatus={checkingStatus}
          isStreaming={isStreaming}
          queueState={queueState}
          thinkingEffort={settings.thinkingEffort}
          sidebarOpen={sidebarOpen}
          onChangeThinkingEffort={(effort) =>
            setSettings((prev) => ({ ...prev, thinkingEffort: effort }))
          }
          onToggleSidebar={() => setSidebarOpen((o) => !o)}
          onRefreshStatus={refreshModelStatus}
          onSend={handleSend}
          onStop={stopStreaming}
          onRegenerate={handleRegenerate}
        />
      )}

      {settingsOpen && (
        <SettingsModal
          settings={settings}
          modelId={modelStatus?.modelId ?? 'Local AI'}
          onSave={setSettings}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  );
}
