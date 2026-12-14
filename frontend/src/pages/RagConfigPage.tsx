import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, RefreshCw, Save } from 'lucide-react';
import { api } from '../api/client';
import type { AppSettings } from '../types';
import { Badge, Button, Card, Input, Select } from '../components/ui/primitives';

export const RagConfigPage: React.FC = () => {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['settings'], queryFn: api.getSettings });
  const [form, setForm] = useState<AppSettings | null>(null);
  const [savedBanner, setSavedBanner] = useState<string | null>(null);
  const [requiresReindex, setRequiresReindex] = useState(false);

  useEffect(() => {
    if (data?.settings && !form) {
      setForm(data.settings);
    }
  }, [data, form]);

  const saveMut = useMutation({
    mutationFn: (payload: Partial<AppSettings>) => api.updateSettings(payload),
    onSuccess: (res) => {
      setForm(res.settings);
      setRequiresReindex(res.requires_reindex);
      setSavedBanner('Configuration saved.');
      qc.invalidateQueries({ queryKey: ['settings'] });
      qc.invalidateQueries({ queryKey: ['system-status'] });
    },
  });

  const reindexMut = useMutation({
    mutationFn: api.reindexAll,
    onSuccess: (res) => {
      setRequiresReindex(false);
      setSavedBanner(
        `Queued ${res.queued_count} document(s) for re-indexing with ${res.embedding_model} (${res.dimension} dims).`
      );
      qc.invalidateQueries({ queryKey: ['documents'] });
      qc.invalidateQueries({ queryKey: ['system-status'] });
    },
  });

  if (!form) return <div className="p-8 text-sm text-[var(--text-muted)]">Loading configuration...</div>;

  const applyPreset = (preset: 'balanced' | 'strict' | 'fast') => {
    if (preset === 'balanced') {
      setForm({
        ...form,
        retrieval_top_k: 6,
        similarity_threshold: 0.25,
        evidence_threshold: 0.28,
        dense_weight: 0.65,
        hybrid_search: true,
        reranking_enabled: true,
        temperature: 0.2,
      });
    } else if (preset === 'strict') {
      setForm({
        ...form,
        retrieval_top_k: 8,
        similarity_threshold: 0.35,
        evidence_threshold: 0.38,
        dense_weight: 0.6,
        hybrid_search: true,
        reranking_enabled: true,
        temperature: 0.1,
      });
    } else {
      setForm({
        ...form,
        retrieval_top_k: 4,
        similarity_threshold: 0.2,
        evidence_threshold: 0.22,
        dense_weight: 0.75,
        hybrid_search: false,
        reranking_enabled: false,
        temperature: 0.3,
      });
    }
  };

  return (
    <div className="p-8 max-w-5xl mx-auto space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-serif-display text-3xl font-semibold text-[var(--text-primary)]">
            RAG Configuration
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            Tune chunking, hybrid retrieval, reranking, and generation parameters.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant={form.config_mode === 'beginner' ? 'primary' : 'secondary'}
            onClick={() => setForm({ ...form, config_mode: 'beginner' })}
          >
            Beginner Presets
          </Button>
          <Button
            size="sm"
            variant={form.config_mode === 'advanced' ? 'primary' : 'secondary'}
            onClick={() => setForm({ ...form, config_mode: 'advanced' })}
          >
            Advanced Mode
          </Button>
        </div>
      </div>

      {savedBanner && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-300">
          {savedBanner}
        </div>
      )}

      {requiresReindex && (
        <Card className="p-4 border-amber-500/40 bg-amber-500/10 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-amber-300">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              Embedding model or chunking settings changed. Re-index your archive to apply changes cleanly without mixing vector dimensions.
            </span>
          </div>
          <Button
            size="sm"
            variant="primary"
            onClick={() => {
              if (window.confirm('Re-index all documents in the archive? This may take a few minutes.')) {
                reindexMut.mutate();
              }
            }}
            disabled={reindexMut.isPending}
          >
            <RefreshCw className="w-3.5 h-3.5" />
            {reindexMut.isPending ? 'Re-indexing...' : 'Re-index All Documents'}
          </Button>
        </Card>
      )}

      {form.config_mode === 'beginner' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Card className="p-5 space-y-2 cursor-pointer hover:border-[var(--accent-gold)]" onClick={() => applyPreset('balanced')}>
            <Badge tone="gold">Recommended</Badge>
            <h3 className="text-sm font-semibold">Balanced Accuracy</h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Hybrid search + local reranking, top-6 chunks, low temperature (0.2) for reliable citations.
            </p>
          </Card>
          <Card className="p-5 space-y-2 cursor-pointer hover:border-[var(--accent-gold)]" onClick={() => applyPreset('strict')}>
            <Badge tone="lavender">High Precision</Badge>
            <h3 className="text-sm font-semibold">Strict Evidence</h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Higher similarity &amp; evidence thresholds (0.38), top-8 chunks, minimal temperature (0.1).
            </p>
          </Card>
          <Card className="p-5 space-y-2 cursor-pointer hover:border-[var(--accent-gold)]" onClick={() => applyPreset('fast')}>
            <Badge tone="neutral">Low Memory</Badge>
            <h3 className="text-sm font-semibold">Fast &amp; Light</h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Dense-only top-4 retrieval for rapid responses on memory-constrained sessions.
            </p>
          </Card>
        </div>
      )}

      {/* Core & Advanced Controls */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <Card className="p-5 space-y-4">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">Retrieval &amp; Ranking</h3>
          <div>
            <label className="block text-xs text-[var(--text-muted)] mb-1">
              Retrieval Top-K: {form.retrieval_top_k}
            </label>
            <input
              type="range"
              min={2}
              max={20}
              value={form.retrieval_top_k}
              onChange={(e) => setForm({ ...form, retrieval_top_k: Number(e.target.value) })}
              className="w-full accent-[var(--accent-gold)]"
            />
          </div>
          <div>
            <label className="block text-xs text-[var(--text-muted)] mb-1">
              Similarity Threshold: {form.similarity_threshold.toFixed(2)}
            </label>
            <input
              type="range"
              min={0}
              max={0.8}
              step={0.05}
              value={form.similarity_threshold}
              onChange={(e) => setForm({ ...form, similarity_threshold: Number(e.target.value) })}
              className="w-full accent-[var(--accent-gold)]"
            />
          </div>
          <div>
            <label className="block text-xs text-[var(--text-muted)] mb-1">
              Evidence Confidence Threshold: {form.evidence_threshold.toFixed(2)}
            </label>
            <input
              type="range"
              min={0.1}
              max={0.8}
              step={0.02}
              value={form.evidence_threshold}
              onChange={(e) => setForm({ ...form, evidence_threshold: Number(e.target.value) })}
              className="w-full accent-[var(--accent-gold)]"
            />
          </div>
          <div>
            <label className="block text-xs text-[var(--text-muted)] mb-1">
              Dense Retrieval Weight: {(form.dense_weight * 100).toFixed(0)}% (Keyword {((1 - form.dense_weight) * 100).toFixed(0)}%)
            </label>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={form.dense_weight}
              onChange={(e) => setForm({ ...form, dense_weight: Number(e.target.value) })}
              className="w-full accent-[var(--accent-gold)]"
            />
          </div>
          <div className="flex items-center justify-between text-xs pt-1">
            <span>Enable Hybrid Search (Dense + BM25)</span>
            <input
              type="checkbox"
              checked={form.hybrid_search}
              onChange={(e) => setForm({ ...form, hybrid_search: e.target.checked })}
              className="accent-[var(--accent-gold)] w-4 h-4"
            />
          </div>
          <div className="flex items-center justify-between text-xs">
            <span>Enable Local Reranking</span>
            <input
              type="checkbox"
              checked={form.reranking_enabled}
              onChange={(e) => setForm({ ...form, reranking_enabled: e.target.checked })}
              className="accent-[var(--accent-gold)] w-4 h-4"
            />
          </div>
        </Card>

        <Card className="p-5 space-y-4">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">Context &amp; Generation</h3>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[var(--text-muted)] mb-1">Context Length (tokens)</label>
              <Input
                type="number"
                value={form.context_length}
                onChange={(e) => setForm({ ...form, context_length: Number(e.target.value) })}
              />
            </div>
            <div>
              <label className="block text-xs text-[var(--text-muted)] mb-1">Max Output Tokens</label>
              <Input
                type="number"
                value={form.max_tokens}
                onChange={(e) => setForm({ ...form, max_tokens: Number(e.target.value) })}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[var(--text-muted)] mb-1">Temperature</label>
              <Input
                type="number"
                step={0.05}
                min={0}
                max={1.5}
                value={form.temperature}
                onChange={(e) => setForm({ ...form, temperature: Number(e.target.value) })}
              />
            </div>
            <div>
              <label className="block text-xs text-[var(--text-muted)] mb-1">Timeout (sec)</label>
              <Input
                type="number"
                value={form.timeout_seconds}
                onChange={(e) => setForm({ ...form, timeout_seconds: Number(e.target.value) })}
              />
            </div>
          </div>
          <div>
            <label className="block text-xs text-[var(--text-muted)] mb-1">Context Assembly Strategy</label>
            <Select
              value={form.context_assembly_strategy}
              onChange={(e) =>
                setForm({
                  ...form,
                  context_assembly_strategy: e.target.value as AppSettings['context_assembly_strategy'],
                })
              }
              className="w-full"
            >
              <option value="relevance">Highest Relevance First</option>
              <option value="document_order">Document &amp; Page Order</option>
              <option value="diverse">Diverse Source Interleaving</option>
            </Select>
          </div>
          <div>
            <label className="block text-xs text-[var(--text-muted)] mb-1">Max Context Chars</label>
            <Input
              type="number"
              value={form.max_context_chars}
              onChange={(e) => setForm({ ...form, max_context_chars: Number(e.target.value) })}
            />
          </div>
        </Card>
      </div>

      {form.config_mode === 'advanced' && (
        <Card className="p-5 space-y-4">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            Document Chunking &amp; OCR (Requires Re-index if Changed)
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs text-[var(--text-muted)] mb-1">Chunk Size (chars)</label>
              <Input
                type="number"
                value={form.chunk_size}
                onChange={(e) => setForm({ ...form, chunk_size: Number(e.target.value) })}
              />
            </div>
            <div>
              <label className="block text-xs text-[var(--text-muted)] mb-1">Chunk Overlap (chars)</label>
              <Input
                type="number"
                value={form.chunk_overlap}
                onChange={(e) => setForm({ ...form, chunk_overlap: Number(e.target.value) })}
              />
            </div>
            <div>
              <label className="block text-xs text-[var(--text-muted)] mb-1">Chunking Strategy</label>
              <Select
                value={form.chunking_strategy}
                onChange={(e) =>
                  setForm({ ...form, chunking_strategy: e.target.value as AppSettings['chunking_strategy'] })
                }
                className="w-full"
              >
                <option value="recursive">Recursive Document-Aware</option>
                <option value="markdown">Markdown Header-Aware</option>
                <option value="fixed">Fixed Character Window</option>
              </Select>
            </div>
          </div>
          <div className="flex items-center justify-between text-xs pt-1">
            <span>Enable Local OCR for Scanned PDFs</span>
            <input
              type="checkbox"
              checked={form.ocr_enabled}
              onChange={(e) => setForm({ ...form, ocr_enabled: e.target.checked })}
              className="accent-[var(--accent-gold)] w-4 h-4"
            />
          </div>
        </Card>
      )}

      <div className="flex justify-end gap-3">
        <Button
          variant="secondary"
          onClick={() => {
            if (window.confirm('Re-index all documents in the archive with current settings?')) {
              reindexMut.mutate();
            }
          }}
          disabled={reindexMut.isPending}
        >
          <RefreshCw className="w-4 h-4" />
          Re-index All
        </Button>
        <Button onClick={() => saveMut.mutate(form)} disabled={saveMut.isPending}>
          <Save className="w-4 h-4" />
          {saveMut.isPending ? 'Saving...' : 'Save Configuration'}
        </Button>
      </div>
    </div>
  );
};
