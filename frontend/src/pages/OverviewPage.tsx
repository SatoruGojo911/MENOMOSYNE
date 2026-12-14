import React from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  BookMarked,
  CheckCircle2,
  Cpu,
  Database,
  FileText,
  Layers,
  MessageSquare,
  Plus,
  Upload,
  XCircle,
} from 'lucide-react';
import { api } from '../api/client';
import type { NavPage } from '../types';
import { Badge, Button, Card } from '../components/ui/primitives';

interface OverviewPageProps {
  onNavigate: (page: NavPage) => void;
  onNewChat: () => void;
  onOpenConversation: (id: string) => void;
  onPreviewDocument: (docId: string) => void;
}

export const OverviewPage: React.FC<OverviewPageProps> = ({
  onNavigate,
  onNewChat,
  onOpenConversation,
  onPreviewDocument,
}) => {
  const { data: status, isLoading } = useQuery({
    queryKey: ['system-status'],
    queryFn: api.getSystemStatus,
    refetchInterval: 8000,
  });

  if (isLoading || !status) {
    return (
      <div className="p-8 text-sm text-[var(--text-muted)]">
        Loading MNEMOSYNE archive status...
      </div>
    );
  }

  const statCards = [
    { label: 'Total Documents', value: status.stats.total_documents, icon: FileText },
    { label: 'Indexed Documents', value: status.stats.indexed_documents, icon: CheckCircle2 },
    { label: 'Indexed Chunks', value: status.stats.total_chunks, icon: Layers },
    { label: 'Libraries', value: status.stats.total_libraries, icon: BookMarked },
    { label: 'Conversations', value: status.stats.total_conversations, icon: MessageSquare },
  ];

  return (
    <div className="p-8 max-w-7xl mx-auto space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-[0.2em] text-[var(--accent-gold)] font-medium">
            Your Knowledge. Your Memory. Your AI.
          </p>
          <h1 className="font-serif-display text-4xl font-semibold text-[var(--text-primary)] mt-1">
            Archive Overview
          </h1>
        </div>
        <div className="flex items-center gap-3">
          <Button variant="secondary" onClick={() => onNavigate('archive')}>
            <Upload className="w-4 h-4" />
            Upload Documents
          </Button>
          <Button variant="primary" onClick={onNewChat}>
            <Plus className="w-4 h-4" />
            New Conversation
          </Button>
        </div>
      </div>

      {/* Key Stats */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        {statCards.map((item) => {
          const Icon = item.icon;
          return (
            <Card key={item.label} className="p-5">
              <div className="flex items-center justify-between text-[var(--text-muted)]">
                <span className="text-xs font-medium">{item.label}</span>
                <Icon className="w-4 h-4 text-[var(--accent-gold)]" />
              </div>
              <div className="text-2xl font-semibold text-[var(--text-primary)] mt-2 font-mono-code">
                {item.value}
              </div>
            </Card>
          );
        })}
      </div>

      {/* System Health & Active Models */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Card className="p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Cpu className="w-4 h-4 text-[var(--accent-gold)]" />
              Ollama Local Inference
            </div>
            {status.ollama.connected ? (
              <Badge tone="green">Connected (v{status.ollama.version})</Badge>
            ) : (
              <Badge tone="red">Disconnected</Badge>
            )}
          </div>
          <div className="text-xs text-[var(--text-secondary)] space-y-1.5 pt-1">
            <div className="flex justify-between">
              <span className="text-[var(--text-muted)]">Active Chat Model</span>
              <span className="font-mono-code text-[var(--text-primary)]">{status.active_models.chat_model}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--text-muted)]">Active Embedding Model</span>
              <span className="font-mono-code text-[var(--text-primary)]">{status.active_models.embedding_model}</span>
            </div>
          </div>
          {!status.ollama.connected && (
            <p className="text-xs text-red-400">
              Ollama is not reachable at {status.ollama.url}. Start it with <code className="font-mono-code">ollama serve</code>.
            </p>
          )}
        </Card>

        <Card className="p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Database className="w-4 h-4 text-[var(--accent-lavender)]" />
              Qdrant Vector Store
            </div>
            {status.qdrant.healthy ? (
              <Badge tone="green">Healthy</Badge>
            ) : (
              <Badge tone="red">Error</Badge>
            )}
          </div>
          <div className="text-xs text-[var(--text-secondary)] space-y-1.5 pt-1">
            <div className="flex justify-between">
              <span className="text-[var(--text-muted)]">Stored Vectors</span>
              <span className="font-mono-code text-[var(--text-primary)]">{status.qdrant.points_count ?? 0}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--text-muted)]">Vector Dimension</span>
              <span className="font-mono-code text-[var(--text-primary)]">
                {status.qdrant.vector_size ?? status.active_models.embedding_dimension}
              </span>
            </div>
          </div>
        </Card>

        <Card className="p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Activity className="w-4 h-4 text-[var(--accent-gold)]" />
              Local Environment
            </div>
            <Badge tone="lavender">{status.hardware.architecture}</Badge>
          </div>
          <div className="text-xs text-[var(--text-secondary)] space-y-1.5 pt-1">
            <div className="flex justify-between">
              <span className="text-[var(--text-muted)]">System</span>
              <span className="text-[var(--text-primary)]">{status.hardware.system}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--text-muted)]">Memory (Available / Total)</span>
              <span className="font-mono-code text-[var(--text-primary)]">
                {status.hardware.ram_available_gb} GB / {status.hardware.ram_total_gb} GB
              </span>
            </div>
          </div>
        </Card>
      </div>

      {/* Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Card className="p-5">
          <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-3">Recently Added Documents</h3>
          {status.recent_added_documents.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">No documents uploaded yet.</p>
          ) : (
            <div className="space-y-2">
              {status.recent_added_documents.map((doc) => (
                <button
                  key={doc.id}
                  onClick={() => onPreviewDocument(doc.id)}
                  className="w-full flex items-center justify-between rounded-lg border border-[var(--border-soft)] bg-[var(--bg-primary)] px-3 py-2 text-left hover:border-[var(--accent-gold)]/50 cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-[var(--text-primary)] truncate">
                      {doc.original_filename}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {doc.file_type.toUpperCase()} • {doc.chunk_count} chunks
                    </div>
                  </div>
                  {doc.indexing_status === 'indexed' ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  ) : doc.indexing_status === 'failed' ? (
                    <XCircle className="w-3.5 h-3.5 text-red-400 shrink-0" />
                  ) : (
                    <Badge tone="gold">{doc.indexing_status}</Badge>
                  )}
                </button>
              ))}
            </div>
          )}
        </Card>

        <Card className="p-5">
          <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-3">Recently Accessed Documents</h3>
          {status.recent_accessed_documents.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">No documents accessed or cited yet.</p>
          ) : (
            <div className="space-y-2">
              {status.recent_accessed_documents.map((doc) => (
                <button
                  key={doc.id}
                  onClick={() => onPreviewDocument(doc.id)}
                  className="w-full flex items-center justify-between rounded-lg border border-[var(--border-soft)] bg-[var(--bg-primary)] px-3 py-2 text-left hover:border-[var(--accent-gold)]/50 cursor-pointer"
                >
                  <span className="text-xs font-medium text-[var(--text-primary)] truncate">
                    {doc.original_filename}
                  </span>
                  <Badge tone="neutral">{doc.file_type.toUpperCase()}</Badge>
                </button>
              ))}
            </div>
          )}
        </Card>

        <Card className="p-5">
          <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-3">Recent Conversations</h3>
          {status.recent_conversations.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">Start a conversation to query your archive.</p>
          ) : (
            <div className="space-y-2">
              {status.recent_conversations.map((conv) => (
                <button
                  key={conv.id}
                  onClick={() => onOpenConversation(conv.id)}
                  className="w-full flex items-center justify-between rounded-lg border border-[var(--border-soft)] bg-[var(--bg-primary)] px-3 py-2 text-left hover:border-[var(--accent-gold)]/50 cursor-pointer"
                >
                  <span className="text-xs font-medium text-[var(--text-primary)] truncate">{conv.title}</span>
                  <MessageSquare className="w-3.5 h-3.5 text-[var(--accent-gold)] shrink-0" />
                </button>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
};
