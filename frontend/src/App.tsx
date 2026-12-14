import React, { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from './api/client';
import type { NavPage } from './types';
import { Sidebar } from './components/layout/Sidebar';
import { DocumentPreviewModal } from './components/viewer/DocumentPreviewModal';
import { OverviewPage } from './pages/OverviewPage';
import { ChatPage } from './pages/ChatPage';
import { ArchivePage } from './pages/ArchivePage';
import { LibrariesPage } from './pages/LibrariesPage';
import { SearchPage } from './pages/SearchPage';
import { ModelStudioPage } from './pages/ModelStudioPage';
import { RagConfigPage } from './pages/RagConfigPage';
import { SettingsPage } from './pages/SettingsPage';

export const App: React.FC = () => {
  const [activePage, setActivePage] = useState<NavPage>('overview');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [chatLibraryIds, setChatLibraryIds] = useState<string[]>([]);
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    const saved = localStorage.getItem('mnemosyne_theme');
    return saved === 'light' ? 'light' : 'dark';
  });

  const [previewDoc, setPreviewDoc] = useState<{
    id: string;
    page?: number | null;
    highlight?: string | null;
  } | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem('mnemosyne_theme', theme);
  }, [theme]);

  const { data: convData } = useQuery({
    queryKey: ['conversations'],
    queryFn: api.listConversations,
  });
  const conversations = convData?.conversations || [];

  const handleNewChat = () => {
    setActiveConversationId(null);
    setChatLibraryIds([]);
    setActivePage('chat');
  };

  const handleChatWithLibrary = (libraryId: string) => {
    setActiveConversationId(null);
    setChatLibraryIds([libraryId]);
    setActivePage('chat');
  };

  const handleOpenConversation = (id: string) => {
    setActiveConversationId(id);
    setActivePage('chat');
  };

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    api.updateSettings({ theme: next }).catch(() => {});
  };

  return (
    <div className="flex h-screen overflow-hidden bg-transparent text-[var(--text-primary)]">
      <Sidebar
        activePage={activePage}
        onNavigate={setActivePage}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        conversations={conversations}
        activeConversationId={activeConversationId}
        onSelectConversation={handleOpenConversation}
        onNewChat={handleNewChat}
        theme={theme}
        onToggleTheme={toggleTheme}
      />

      <main className="flex-1 overflow-y-auto min-w-0">
        {activePage === 'overview' && (
          <OverviewPage
            onNavigate={setActivePage}
            onNewChat={handleNewChat}
            onOpenConversation={handleOpenConversation}
            onPreviewDocument={(docId) => setPreviewDoc({ id: docId })}
          />
        )}
        {activePage === 'chat' && (
          <ChatPage
            conversationId={activeConversationId}
            initialLibraryIds={chatLibraryIds}
            onConversationCreated={(id) => setActiveConversationId(id)}
            onConversationDeleted={() => setActiveConversationId(null)}
            onPreviewDocument={(docId, page, highlight) =>
              setPreviewDoc({ id: docId, page, highlight })
            }
          />
        )}
        {activePage === 'archive' && (
          <ArchivePage onPreviewDocument={(docId) => setPreviewDoc({ id: docId })} />
        )}
        {activePage === 'libraries' && (
          <LibrariesPage onChatWithLibrary={handleChatWithLibrary} />
        )}
        {activePage === 'search' && (
          <SearchPage
            onPreviewDocument={(docId, page, highlight) =>
              setPreviewDoc({ id: docId, page, highlight })
            }
          />
        )}
        {activePage === 'models' && <ModelStudioPage />}
        {activePage === 'rag-config' && <RagConfigPage />}
        {activePage === 'settings' && (
          <SettingsPage theme={theme} onToggleTheme={toggleTheme} />
        )}
      </main>

      <DocumentPreviewModal
        documentId={previewDoc?.id || null}
        initialPage={previewDoc?.page}
        highlightText={previewDoc?.highlight}
        onClose={() => setPreviewDoc(null)}
      />
    </div>
  );
};

export default App;
