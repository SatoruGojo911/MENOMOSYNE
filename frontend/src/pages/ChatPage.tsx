import React, { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeHighlight from 'rehype-highlight';
import {
  AlertCircle,
  BookOpen,
  Check,
  Copy,
  Edit3,
  Eye,
  FileText,
  RefreshCw,
  Send,
  Sparkles,
  Square,
  Trash2,
} from 'lucide-react';
import { api } from '../api/client';
import type { ChatMessage, Citation } from '../types';
import { Badge, Button, Card, Input } from '../components/ui/primitives';

interface ChatPageProps {
  conversationId: string | null;
  initialLibraryIds?: string[];
  onConversationCreated: (id: string) => void;
  onConversationDeleted: () => void;
  onPreviewDocument: (docId: string, page?: number | null, highlight?: string | null) => void;
}

export const ChatPage: React.FC<ChatPageProps> = ({
  conversationId,
  initialLibraryIds = [],
  onConversationCreated,
  onConversationDeleted,
  onPreviewDocument,
}) => {
  const qc = useQueryClient();
  const [input, setInput] = useState('');
  const [selectedLibraryIds, setSelectedLibraryIds] = useState<string[]>(initialLibraryIds);
  const [streaming, setStreaming] = useState(false);
  const [streamText, setStreamText] = useState('');
  const [streamCitations, setStreamCitations] = useState<Citation[]>([]);
  const [streamEvidenceOk, setStreamEvidenceOk] = useState<boolean>(true);
  const [pendingUserMsg, setPendingUserMsg] = useState<string | null>(null);
  const [activeCitations, setActiveCitations] = useState<Citation[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [renameTitle, setRenameTitle] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const { data: libData } = useQuery({ queryKey: ['libraries'], queryFn: api.listLibraries });
  const libraries = libData?.libraries || [];

  const { data: conv } = useQuery({
    queryKey: ['conversation', conversationId],
    queryFn: () => api.getConversation(conversationId!),
    enabled: !!conversationId,
  });

  useEffect(() => {
    if (conv) {
      setSelectedLibraryIds(conv.library_ids || []);
      setRenameTitle(conv.title);
      const msgs = conv.messages || [];
      const lastAssistant = [...msgs].reverse().find((m) => m.role === 'assistant');
      setActiveCitations(lastAssistant?.citations || []);
    } else {
      setActiveCitations([]);
    }
  }, [conv]);

  useEffect(() => {
    if (!conversationId && initialLibraryIds.length > 0) {
      setSelectedLibraryIds(initialLibraryIds);
    }
  }, [conversationId, initialLibraryIds]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [conv?.messages, streamText, pendingUserMsg]);

  const renameMut = useMutation({
    mutationFn: (title: string) => api.updateConversation(conversationId!, { title }),
    onSuccess: () => {
      setRenaming(false);
      qc.invalidateQueries({ queryKey: ['conversation', conversationId] });
      qc.invalidateQueries({ queryKey: ['conversations'] });
    },
  });

  const deleteMut = useMutation({
    mutationFn: () => api.deleteConversation(conversationId!),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['conversations'] });
      qc.invalidateQueries({ queryKey: ['system-status'] });
      onConversationDeleted();
    },
  });

  const toggleLibrary = (libId: string) => {
    setSelectedLibraryIds((prev) => {
      const next = prev.includes(libId) ? prev.filter((id) => id !== libId) : [...prev, libId];
      if (conversationId) {
        api.updateConversation(conversationId, { library_ids: next }).catch(() => {});
      }
      return next;
    });
  };

  const sendMessage = async (textToSend: string, regenerate = false) => {
    const trimmed = textToSend.trim();
    if (!trimmed || streaming) return;

    setErrorMsg(null);
    setStreaming(true);
    setStreamText('');
    setStreamCitations([]);
    setStreamEvidenceOk(true);
    if (!regenerate) {
      setPendingUserMsg(trimmed);
      setInput('');
    }

    const controller = new AbortController();
    abortRef.current = controller;
    let createdConvId = conversationId;

    try {
      const resp = await fetch('/api/chat/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          conversation_id: conversationId,
          message: trimmed,
          library_ids: selectedLibraryIds,
          regenerate,
        }),
        signal: controller.signal,
      });

      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`);
      }

      const reader = resp.body?.getReader();
      const decoder = new TextDecoder();
      if (reader) {
        let buffer = '';
        let currentEvent = 'message';
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';

          for (const rawLine of lines) {
            const line = rawLine.trimEnd();
            if (line.startsWith('event:')) {
              currentEvent = line.slice(6).trim();
            } else if (line.startsWith('data:')) {
              const payloadStr = line.slice(5).trim();
              if (!payloadStr) continue;
              try {
                const payload = JSON.parse(payloadStr);
                if (currentEvent === 'meta' && payload.conversation_id) {
                  createdConvId = payload.conversation_id;
                  if (!conversationId) {
                    onConversationCreated(payload.conversation_id);
                  }
                } else if (currentEvent === 'citations') {
                  setStreamCitations(payload.citations || []);
                  setActiveCitations(payload.citations || []);
                  setStreamEvidenceOk(Boolean(payload.evidence_sufficient));
                } else if (currentEvent === 'token' && payload.token) {
                  setStreamText((prev) => prev + payload.token);
                } else if (currentEvent === 'error') {
                  setErrorMsg(payload.error || 'Generation error');
                }
              } catch {
                // ignore malformed chunk
              }
            }
          }
        }
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setErrorMsg((err as Error).message);
      }
    } finally {
      setStreaming(false);
      setPendingUserMsg(null);
      setStreamText('');
      abortRef.current = null;
      const targetId = createdConvId || conversationId;
      if (targetId) {
        qc.invalidateQueries({ queryKey: ['conversation', targetId] });
      }
      qc.invalidateQueries({ queryKey: ['conversations'] });
      qc.invalidateQueries({ queryKey: ['system-status'] });
    }
  };

  const stopGeneration = () => {
    abortRef.current?.abort();
  };

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const messages: ChatMessage[] = conv?.messages || [];
  const lastUserMessage = [...messages].reverse().find((m) => m.role === 'user');

  return (
    <div className="flex h-screen overflow-hidden">
      {/* Main Chat Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <div className="px-6 py-3.5 border-b border-[var(--border-soft)] bg-[var(--bg-surface)] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            {renaming && conversationId ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (renameTitle.trim()) renameMut.mutate(renameTitle.trim());
                }}
                className="flex items-center gap-2"
              >
                <Input
                  value={renameTitle}
                  onChange={(e) => setRenameTitle(e.target.value)}
                  className="py-1 text-sm w-64"
                  autoFocus
                />
                <Button size="sm" type="submit">
                  Save
                </Button>
                <Button size="sm" variant="ghost" type="button" onClick={() => setRenaming(false)}>
                  Cancel
                </Button>
              </form>
            ) : (
              <>
                <h2 className="font-serif-display text-xl font-semibold text-[var(--text-primary)] truncate">
                  {conv?.title || 'New Conversation'}
                </h2>
                {conversationId && (
                  <>
                    <Button size="sm" variant="ghost" onClick={() => setRenaming(true)} title="Rename">
                      <Edit3 className="w-3.5 h-3.5" />
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      title="Delete conversation"
                      onClick={() => {
                        if (window.confirm('Delete this conversation?')) deleteMut.mutate();
                      }}
                    >
                      <Trash2 className="w-3.5 h-3.5 text-red-400" />
                    </Button>
                  </>
                )}
              </>
            )}
          </div>

          {/* Library Scope Selector */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-[var(--text-muted)] mr-1">Scope:</span>
            <button
              onClick={() => {
                setSelectedLibraryIds([]);
                if (conversationId) {
                  api.updateConversation(conversationId, { library_ids: [] }).catch(() => {});
                }
              }}
              className={`rounded-full px-2.5 py-1 text-xs border transition cursor-pointer ${
                selectedLibraryIds.length === 0
                  ? 'bg-[var(--accent-gold-soft)] border-[var(--accent-gold)] text-[var(--accent-gold)] font-medium'
                  : 'border-[var(--border-soft)] text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]'
              }`}
            >
              All Libraries
            </button>
            {libraries.map((lib) => {
              const active = selectedLibraryIds.includes(lib.id);
              return (
                <button
                  key={lib.id}
                  onClick={() => toggleLibrary(lib.id)}
                  className={`rounded-full px-2.5 py-1 text-xs border transition cursor-pointer ${
                    active
                      ? 'bg-[var(--accent-lavender-soft)] border-[var(--accent-lavender)] text-[var(--accent-lavender)] font-medium'
                      : 'border-[var(--border-soft)] text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]'
                  }`}
                >
                  {lib.name}
                </button>
              );
            })}
          </div>
        </div>

        {/* Messages Feed */}
        <div className="flex-1 overflow-y-auto px-6 py-6 space-y-6">
          {messages.length === 0 && !pendingUserMsg && !streaming && (
            <div className="max-w-2xl mx-auto text-center py-16 space-y-4">
              <Sparkles className="w-8 h-8 text-[var(--accent-gold)] mx-auto" />
              <h3 className="font-serif-display text-2xl font-semibold text-[var(--text-primary)]">
                Ask Mnemosyne
              </h3>
              <p className="text-sm text-[var(--text-secondary)]">
                Query your personal archive with verifiable citations. Select specific libraries above or search across all knowledge.
              </p>
            </div>
          )}

          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`max-w-3xl mx-auto ${msg.role === 'user' ? 'flex justify-end' : ''}`}
            >
              {msg.role === 'user' ? (
                <div className="rounded-2xl rounded-br-sm bg-[var(--accent-gold-soft)] border border-[var(--accent-gold)]/30 px-4 py-3 text-sm text-[var(--text-primary)] max-w-[80%]">
                  {msg.content}
                </div>
              ) : (
                <Card
                  className="p-5 space-y-3"
                  onClick={() => msg.citations?.length && setActiveCitations(msg.citations)}
                >
                  <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                    <div className="flex items-center gap-2">
                      <span className="font-serif-display text-sm font-semibold text-[var(--accent-gold)]">
                        MNEMOSYNE
                      </span>
                      {msg.model_used && <Badge tone="neutral">{msg.model_used}</Badge>}
                      {!msg.evidence_sufficient && (
                        <Badge tone="red">
                          <AlertCircle className="w-3 h-3" /> Low Archive Evidence
                        </Badge>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleCopy(msg.id, msg.content)}
                        title="Copy response"
                      >
                        {copiedId === msg.id ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      </Button>
                    </div>
                  </div>

                  <div className="prose-mnemosyne text-sm text-[var(--text-primary)]">
                    <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight]}>
                      {msg.content}
                    </ReactMarkdown>
                  </div>

                  {msg.citations && msg.citations.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-2 border-t border-[var(--border-soft)]">
                      {msg.citations.map((cit) => (
                        <button
                          key={cit.chunk_id}
                          onClick={() => {
                            setActiveCitations(msg.citations);
                            onPreviewDocument(cit.document_id, cit.page_number, cit.excerpt);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-soft)] bg-[var(--bg-primary)] px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:border-[var(--accent-gold)] hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          <span className="font-mono-code text-[var(--accent-gold)]">[{cit.index}]</span>
                          <span className="truncate max-w-[160px]">{cit.filename}</span>
                          {cit.page_number && <span className="text-[var(--text-muted)]">p.{cit.page_number}</span>}
                        </button>
                      ))}
                    </div>
                  )}

                  {msg.follow_ups && msg.follow_ups.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {msg.follow_ups.map((q, i) => (
                        <button
                          key={i}
                          onClick={() => sendMessage(q)}
                          className="rounded-full border border-[var(--border-soft)] bg-[var(--bg-elevated)]/60 px-3 py-1 text-xs text-[var(--text-secondary)] hover:border-[var(--accent-lavender)] hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  )}
                </Card>
              )}
            </div>
          ))}

          {/* Pending & Streaming State */}
          {pendingUserMsg && (
            <div className="max-w-3xl mx-auto flex justify-end">
              <div className="rounded-2xl rounded-br-sm bg-[var(--accent-gold-soft)] border border-[var(--accent-gold)]/30 px-4 py-3 text-sm text-[var(--text-primary)] max-w-[80%]">
                {pendingUserMsg}
              </div>
            </div>
          )}

          {streaming && (
            <div className="max-w-3xl mx-auto">
              <Card className="p-5 space-y-3">
                <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                  <span className="font-serif-display text-sm font-semibold text-[var(--accent-gold)]">
                    MNEMOSYNE (thinking...)
                  </span>
                  {!streamEvidenceOk && <Badge tone="red">Low Archive Evidence</Badge>}
                </div>
                <div className="prose-mnemosyne text-sm text-[var(--text-primary)]">
                  <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight]}>
                    {streamText || 'Retrieving relevant archive excerpts...'}
                  </ReactMarkdown>
                </div>
                {streamCitations.length > 0 && (
                  <div className="text-[11px] text-[var(--text-muted)]">
                    Retrieved {streamCitations.length} source excerpt(s)
                  </div>
                )}
              </Card>
            </div>
          )}

          {errorMsg && (
            <div className="max-w-3xl mx-auto rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-400">
              {errorMsg}
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Input Composer */}
        <div className="px-6 py-4 border-t border-[var(--border-soft)] bg-[var(--bg-surface)]">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage(input);
            }}
            className="max-w-3xl mx-auto flex items-center gap-2"
          >
            <Input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask a question grounded in your knowledge archive..."
              disabled={streaming}
            />
            {streaming ? (
              <Button type="button" variant="danger" onClick={stopGeneration}>
                <Square className="w-4 h-4" />
                Stop
              </Button>
            ) : (
              <>
                {lastUserMessage && (
                  <Button
                    type="button"
                    variant="secondary"
                    title="Regenerate last response"
                    onClick={() => sendMessage(lastUserMessage.content, true)}
                  >
                    <RefreshCw className="w-4 h-4" />
                  </Button>
                )}
                <Button type="submit" disabled={!input.trim()}>
                  <Send className="w-4 h-4" />
                  Send
                </Button>
              </>
            )}
          </form>
        </div>
      </div>

      {/* Right-Hand Source Citations Panel */}
      <aside className="hidden xl:flex w-[340px] flex-col border-l border-[var(--border-soft)] bg-[var(--bg-surface)] shrink-0">
        <div className="px-4 py-4 border-b border-[var(--border-soft)] flex items-center gap-2">
          <BookOpen className="w-4 h-4 text-[var(--accent-gold)]" />
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            Sources ({activeCitations.length})
          </h3>
        </div>
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {activeCitations.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">
              Document citations for the active response will appear here. Click any citation to inspect the original source.
            </p>
          ) : (
            activeCitations.map((cit) => (
              <div
                key={cit.chunk_id}
                className="rounded-lg border border-[var(--border-soft)] bg-[var(--bg-primary)] p-3.5 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-mono-code text-xs font-semibold text-[var(--accent-gold)]">
                      [{cit.index}]
                    </span>
                    <FileText className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                    <span className="text-xs font-medium text-[var(--text-primary)] truncate">
                      {cit.filename}
                    </span>
                  </div>
                  <Badge tone="lavender">{(cit.score * 100).toFixed(0)}%</Badge>
                </div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  {cit.page_number ? `Page ${cit.page_number}` : 'Section'} • Chunk #{(cit.chunk_index ?? 0) + 1}
                </div>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed line-clamp-5">
                  {cit.excerpt}
                </p>
                <Button
                  size="sm"
                  variant="secondary"
                  className="w-full"
                  onClick={() => onPreviewDocument(cit.document_id, cit.page_number, cit.excerpt)}
                >
                  <Eye className="w-3.5 h-3.5" />
                  Inspect Source
                </Button>
              </div>
            ))
          )}
        </div>
      </aside>
    </div>
  );
};
