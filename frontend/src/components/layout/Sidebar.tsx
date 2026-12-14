import React from 'react';
import {
  Archive,
  BookMarked,
  ChevronLeft,
  ChevronRight,
  Cpu,
  LayoutDashboard,
  MessageSquare,
  Moon,
  Plus,
  Search,
  Settings,
  SlidersHorizontal,
  Sun,
  Upload,
} from 'lucide-react';
import type { Conversation, NavPage } from '../../types';
import { MnemosyneLogo } from './MnemosyneLogo';
import { cn } from '../ui/primitives';

interface SidebarProps {
  activePage: NavPage;
  onNavigate: (page: NavPage) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  conversations: Conversation[];
  activeConversationId: string | null;
  onSelectConversation: (id: string) => void;
  onNewChat: () => void;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
}

const NAV_ITEMS: Array<{ id: NavPage; label: string; icon: React.FC<{ className?: string }> }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'chat', label: 'Chat with Mnemosyne', icon: MessageSquare },
  { id: 'archive', label: 'The Archive', icon: Archive },
  { id: 'libraries', label: 'Libraries', icon: BookMarked },
  { id: 'search', label: 'Semantic Search', icon: Search },
  { id: 'models', label: 'Model Studio', icon: Cpu },
  { id: 'rag-config', label: 'RAG Configuration', icon: SlidersHorizontal },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export const Sidebar: React.FC<SidebarProps> = ({
  activePage,
  onNavigate,
  collapsed,
  onToggleCollapse,
  conversations,
  activeConversationId,
  onSelectConversation,
  onNewChat,
  theme,
  onToggleTheme,
}) => {
  return (
    <aside
      className={cn(
        'flex h-screen flex-col border-r border-[var(--border-soft)] bg-[var(--bg-surface)] transition-all duration-200 select-none shrink-0',
        collapsed ? 'w-[72px]' : 'w-[264px]'
      )}
    >
      {/* Brand Header */}
      <div className="flex items-center justify-between px-4 py-4 border-b border-[var(--border-soft)]">
        <div className="flex items-center gap-3 overflow-hidden">
          <MnemosyneLogo className="w-8 h-8 shrink-0" />
          {!collapsed && (
            <div className="min-w-0">
              <div className="font-serif-display text-lg font-bold tracking-wider text-[var(--text-primary)] leading-none">
                MNEMOSYNE
              </div>
              <div className="text-[10px] tracking-wide text-[var(--text-muted)] mt-1 truncate">
                Personal Knowledge Archive
              </div>
            </div>
          )}
        </div>
        <button
          onClick={onToggleCollapse}
          className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>
      </div>

      {/* Quick Actions */}
      <div className="px-3 py-3 space-y-1.5 border-b border-[var(--border-soft)]">
        <button
          onClick={onNewChat}
          className={cn(
            'w-full flex items-center gap-2.5 rounded-lg bg-[var(--accent-gold)] text-[#1e1e1e] font-medium px-3 py-2 text-xs hover:opacity-90 transition cursor-pointer',
            collapsed && 'justify-center px-0'
          )}
          title="New Conversation"
        >
          <Plus className="w-4 h-4 shrink-0" />
          {!collapsed && <span>New Conversation</span>}
        </button>
        <button
          onClick={() => onNavigate('archive')}
          className={cn(
            'w-full flex items-center gap-2.5 rounded-lg border border-[var(--border-soft)] bg-[var(--bg-elevated)] text-[var(--text-primary)] px-3 py-2 text-xs hover:border-[var(--accent-gold)]/50 transition cursor-pointer',
            collapsed && 'justify-center px-0'
          )}
          title="Upload Documents"
        >
          <Upload className="w-4 h-4 shrink-0 text-[var(--accent-gold)]" />
          {!collapsed && <span>Upload to Archive</span>}
        </button>
      </div>

      {/* Navigation */}
      <nav className="px-2.5 py-3 space-y-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activePage === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onNavigate(item.id)}
              title={collapsed ? item.label : undefined}
              className={cn(
                'w-full flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition cursor-pointer',
                active
                  ? 'bg-[var(--accent-gold-soft)] text-[var(--accent-gold)] font-medium'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]',
                collapsed && 'justify-center px-0'
              )}
            >
              <Icon className="w-4 h-4 shrink-0" />
              {!collapsed && <span className="truncate">{item.label}</span>}
            </button>
          );
        })}
      </nav>

      {/* Recent Conversations */}
      {!collapsed && (
        <div className="flex-1 overflow-y-auto px-3 py-2 border-t border-[var(--border-soft)]">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] px-1 mb-2">
            Recent Conversations
          </div>
          {conversations.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] px-1">No conversations yet.</p>
          ) : (
            <div className="space-y-1">
              {conversations.slice(0, 12).map((conv) => (
                <button
                  key={conv.id}
                  onClick={() => onSelectConversation(conv.id)}
                  className={cn(
                    'w-full text-left rounded-lg px-2.5 py-1.5 text-xs truncate transition cursor-pointer',
                    activePage === 'chat' && activeConversationId === conv.id
                      ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--border-soft)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]'
                  )}
                >
                  {conv.title}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Footer Theme Toggle */}
      <div className="mt-auto px-3 py-3 border-t border-[var(--border-soft)] flex items-center justify-between">
        {!collapsed && (
          <span className="text-[11px] text-[var(--text-muted)]">100% Local &amp; Private</span>
        )}
        <button
          onClick={onToggleTheme}
          className={cn(
            'p-2 rounded-lg border border-[var(--border-soft)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer',
            collapsed && 'mx-auto'
          )}
          title={theme === 'dark' ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
        >
          {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>
      </div>
    </aside>
  );
};
