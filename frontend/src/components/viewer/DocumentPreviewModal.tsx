import React, { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileText,
  Search,
  X,
} from 'lucide-react';
import { api } from '../../api/client';
import { Badge, Button, Input } from '../ui/primitives';

interface DocumentPreviewModalProps {
  documentId: string | null;
  initialPage?: number | null;
  highlightText?: string | null;
  onClose: () => void;
}

export const DocumentPreviewModal: React.FC<DocumentPreviewModalProps> = ({
  documentId,
  initialPage,
  highlightText,
  onClose,
}) => {
  const [viewMode, setViewMode] = useState<'text' | 'pdf'>('text');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState<number>(initialPage || 1);

  const { data, isLoading, error } = useQuery({
    queryKey: ['document-content', documentId],
    queryFn: () => api.getDocumentContent(documentId!),
    enabled: !!documentId,
  });

  useEffect(() => {
    setPage(initialPage || 1);
  }, [initialPage, documentId]);

  useEffect(() => {
    if (data?.document.file_type === 'pdf') {
      setViewMode('pdf');
    } else {
      setViewMode('text');
    }
  }, [data?.document.file_type, documentId]);

  if (!documentId) return null;

  const doc = data?.document;
  const chunks = data?.chunks || [];
  const filteredChunks = searchQuery.trim()
    ? chunks.filter((c) => c.content.toLowerCase().includes(searchQuery.toLowerCase()))
    : chunks;

  const renderHighlighted = (text: string) => {
    const terms = [searchQuery.trim(), highlightText?.trim().slice(0, 80)].filter(
      (t): t is string => !!t && t.length >= 3
    );
    if (terms.length === 0) return text;
    const needle = terms[0];
    const idx = text.toLowerCase().indexOf(needle.toLowerCase());
    if (idx === -1) return text;
    return (
      <>
        {text.slice(0, idx)}
        <mark className="bg-[var(--accent-gold)]/35 text-[var(--text-primary)] rounded px-0.5">
          {text.slice(idx, idx + needle.length)}
        </mark>
        {text.slice(idx + needle.length)}
      </>
    );
  };

  return (
    <div className="fixed inset-y-0 right-0 z-50 w-full max-w-2xl border-l border-[var(--border-soft)] bg-[var(--bg-surface)] shadow-2xl flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-soft)]">
        <div className="flex items-center gap-3 min-w-0">
          <FileText className="w-5 h-5 text-[var(--accent-gold)] shrink-0" />
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-[var(--text-primary)] truncate">
              {doc?.original_filename || 'Loading document...'}
            </h3>
            {doc && (
              <div className="flex items-center gap-2 mt-0.5 text-xs text-[var(--text-muted)]">
                <Badge tone="gold">{doc.file_type.toUpperCase()}</Badge>
                <span>{(doc.file_size / 1024).toFixed(1)} KB</span>
                <span>•</span>
                <span>{doc.page_count} pages</span>
                <span>•</span>
                <span>{doc.chunk_count} chunks</span>
              </div>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {doc && (
            <a
              href={api.getDocumentFileUrl(doc.id)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-soft)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] hover:border-[var(--accent-gold)]"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Open Original
            </a>
          )}
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 border-b border-[var(--border-soft)] bg-[var(--bg-elevated)]/50">
        <div className="flex items-center gap-1.5">
          {doc?.file_type === 'pdf' && (
            <>
              <Button
                size="sm"
                variant={viewMode === 'pdf' ? 'primary' : 'secondary'}
                onClick={() => setViewMode('pdf')}
              >
                PDF View
              </Button>
              <Button
                size="sm"
                variant={viewMode === 'text' ? 'primary' : 'secondary'}
                onClick={() => setViewMode('text')}
              >
                Extracted Text
              </Button>
            </>
          )}
          {doc && doc.page_count > 1 && (
            <div className="flex items-center gap-1 ml-2">
              <Button size="sm" variant="ghost" onClick={() => setPage((p) => Math.max(1, p - 1))}>
                <ChevronLeft className="w-3.5 h-3.5" />
              </Button>
              <span className="text-xs text-[var(--text-secondary)] font-mono-code">
                Page {page}/{doc.page_count}
              </span>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setPage((p) => Math.min(doc.page_count, p + 1))}
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </Button>
            </div>
          )}
        </div>

        {viewMode === 'text' && (
          <div className="relative w-56">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search in document..."
              className="pl-8 py-1 text-xs"
            />
          </div>
        )}
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-5">
        {isLoading && <div className="text-sm text-[var(--text-muted)]">Loading document preview...</div>}
        {error && <div className="text-sm text-red-400">Failed to load preview: {(error as Error).message}</div>}

        {doc && viewMode === 'pdf' && (
          <iframe
            key={`${doc.id}-${page}`}
            src={`${api.getDocumentFileUrl(doc.id)}#page=${page}`}
            title={doc.original_filename}
            className="w-full h-full min-h-[70vh] rounded-lg border border-[var(--border-soft)] bg-white"
          />
        )}

        {doc && viewMode === 'text' && (
          <div className="space-y-4">
            {filteredChunks.length === 0 ? (
              <div className="text-sm text-[var(--text-muted)]">No matching text chunks found.</div>
            ) : (
              filteredChunks.map((chunk) => {
                const isCited =
                  (initialPage && chunk.page_number === initialPage) ||
                  (highlightText && chunk.content.includes(highlightText.slice(0, 60)));
                return (
                  <div
                    key={chunk.id}
                    className={`rounded-lg border p-4 text-sm leading-relaxed ${
                      isCited
                        ? 'border-[var(--accent-gold)] bg-[var(--accent-gold-soft)]'
                        : 'border-[var(--border-soft)] bg-[var(--bg-primary)]'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-2 text-xs text-[var(--text-muted)] font-mono-code">
                      <span>Chunk #{chunk.chunk_index + 1}</span>
                      {chunk.page_number && <span>Page {chunk.page_number}</span>}
                    </div>
                    <div className="whitespace-pre-wrap text-[var(--text-primary)]">
                      {renderHighlighted(chunk.content)}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    </div>
  );
};
