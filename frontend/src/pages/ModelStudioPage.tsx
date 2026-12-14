import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Cpu, Download, Play, RefreshCw } from 'lucide-react';
import { api } from '../api/client';
import { Badge, Button, Card, Input } from '../components/ui/primitives';

export const ModelStudioPage: React.FC = () => {
  const qc = useQueryClient();
  const [pullName, setPullName] = useState('');
  const [pullStatus, setPullStatus] = useState<string | null>(null);
  const [pulling, setPulling] = useState(false);
  const [testPrompt, setTestPrompt] = useState('Summarize in one sentence why local privacy matters.');
  const [testResult, setTestResult] = useState<string | null>(null);
  const [reindexNotice, setReindexNotice] = useState(false);

  const { data, refetch } = useQuery({
    queryKey: ['models'],
    queryFn: api.listModels,
  });

  const selectMut = useMutation({
    mutationFn: api.selectModels,
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['models'] });
      qc.invalidateQueries({ queryKey: ['system-status'] });
      qc.invalidateQueries({ queryKey: ['settings'] });
      if (res.requires_reindex) setReindexNotice(true);
    },
  });

  const testMut = useMutation({
    mutationFn: api.testModel,
    onSuccess: (res) => {
      if (res.type === 'embedding') {
        setTestResult(`Embedding model '${res.model}' OK — vector dimension: ${res.dimensions}`);
      } else {
        setTestResult(`${res.model}: ${res.response}`);
      }
    },
    onError: (err: Error) => setTestResult(`Test failed: ${err.message}`),
  });

  const handlePull = async (modelName: string) => {
    if (!modelName.trim() || pulling) return;
    setPulling(true);
    setPullStatus(`Starting download for ${modelName}...`);
    try {
      const resp = await fetch('/api/models/pull', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: modelName.trim() }),
      });
      const reader = resp.body?.getReader();
      const decoder = new TextDecoder();
      if (reader) {
        let buffer = '';
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';
          for (const line of lines) {
            if (line.startsWith('data:')) {
              try {
                const payload = JSON.parse(line.slice(5).trim());
                if (payload.error) {
                  setPullStatus(`Error: ${payload.error}`);
                } else if (payload.total && payload.completed) {
                  const pct = Math.round((payload.completed / payload.total) * 100);
                  setPullStatus(`${payload.status || 'Downloading'}: ${pct}%`);
                } else if (payload.status) {
                  setPullStatus(payload.status);
                }
              } catch {
                // ignore
              }
            }
          }
        }
      }
      setPullStatus(`Completed pull for ${modelName}`);
      refetch();
    } catch (err) {
      setPullStatus(`Pull failed: ${(err as Error).message}`);
    } finally {
      setPulling(false);
    }
  };

  const installed = data?.installed || [];
  const active = data?.active;
  const recommended = data?.recommended;

  return (
    <div className="p-8 max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-serif-display text-3xl font-semibold text-[var(--text-primary)]">
            Model Studio
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            Manage local Ollama chat and embedding models optimized for Apple Silicon.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {data?.ollama.connected ? (
            <Badge tone="green">Ollama Connected (v{data.ollama.version})</Badge>
          ) : (
            <Badge tone="red">Ollama Disconnected</Badge>
          )}
          <Button variant="secondary" size="sm" onClick={() => refetch()}>
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </Button>
        </div>
      </div>

      {reindexNotice && (
        <Card className="p-4 border-amber-500/40 bg-amber-500/10 text-xs text-amber-300 flex items-center justify-between">
          <span>
            Embedding model changed. Go to RAG Configuration or click "Re-index All" before searching or chatting so vector dimensions stay consistent.
          </span>
          <button onClick={() => setReindexNotice(false)} className="underline cursor-pointer">
            Dismiss
          </button>
        </Card>
      )}

      {/* Installed Models */}
      <Card className="p-5 space-y-4">
        <h2 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
          <Cpu className="w-4 h-4 text-[var(--accent-gold)]" />
          Locally Installed Models ({installed.length})
        </h2>
        {installed.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">
            No models found. Ensure Ollama is running and pull a model below.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {installed.map((m) => {
              const isChatActive = active?.chat_model === m.name;
              const isEmbedActive = active?.embedding_model === m.name;
              return (
                <div
                  key={m.name}
                  className="rounded-lg border border-[var(--border-soft)] bg-[var(--bg-primary)] p-4 flex flex-col justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-code text-sm font-semibold text-[var(--text-primary)]">
                        {m.name}
                      </span>
                      <Badge tone={m.type === 'embedding' ? 'lavender' : 'gold'}>
                        {m.type}
                      </Badge>
                    </div>
                    <div className="text-xs text-[var(--text-muted)] mt-1">
                      {(m.size / 1024 ** 3).toFixed(2)} GB
                      {m.parameter_size ? ` • ${m.parameter_size}` : ''}
                      {m.quantization_level ? ` • ${m.quantization_level}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {m.type === 'chat' ? (
                      <Button
                        size="sm"
                        variant={isChatActive ? 'primary' : 'secondary'}
                        onClick={() => selectMut.mutate({ chat_model: m.name })}
                      >
                        {isChatActive && <Check className="w-3.5 h-3.5" />}
                        {isChatActive ? 'Active Chat' : 'Use for Chat'}
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant={isEmbedActive ? 'primary' : 'secondary'}
                        onClick={() => selectMut.mutate({ embedding_model: m.name })}
                      >
                        {isEmbedActive && <Check className="w-3.5 h-3.5" />}
                        {isEmbedActive ? 'Active Embedding' : 'Use for Embeddings'}
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => testMut.mutate({ name: m.name, prompt: testPrompt })}
                      disabled={testMut.isPending}
                    >
                      <Play className="w-3.5 h-3.5" />
                      Test
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Test Output */}
      <Card className="p-5 space-y-3">
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">Model Test Prompt</h2>
        <div className="flex gap-2">
          <Input value={testPrompt} onChange={(e) => setTestPrompt(e.target.value)} />
          <Button
            variant="secondary"
            onClick={() => active?.chat_model && testMut.mutate({ name: active.chat_model, prompt: testPrompt })}
            disabled={testMut.isPending}
          >
            Test Active Chat
          </Button>
        </div>
        {testResult && (
          <div className="rounded-lg border border-[var(--border-soft)] bg-[var(--bg-primary)] p-3 text-xs text-[var(--text-secondary)]">
            {testResult}
          </div>
        )}
      </Card>

      {/* Pull Model & Recommendations */}
      <Card className="p-5 space-y-4">
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">
          Download Local Models via Ollama
        </h2>
        <div className="flex gap-2">
          <Input
            value={pullName}
            onChange={(e) => setPullName(e.target.value)}
            placeholder="Enter Ollama model tag (e.g., nomic-embed-text, llama3.2, qwen3.5:4b)"
          />
          <Button onClick={() => handlePull(pullName)} disabled={pulling || !pullName.trim()}>
            <Download className="w-4 h-4" />
            {pulling ? 'Pulling...' : 'Pull Model'}
          </Button>
        </div>
        {pullStatus && (
          <div className="text-xs font-mono-code text-[var(--accent-gold)]">{pullStatus}</div>
        )}

        {recommended && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-2">
                Recommended Chat Models (8–16 GB RAM)
              </div>
              <div className="space-y-2">
                {recommended.chat.map((r) => (
                  <div
                    key={r.name}
                    className="rounded-lg border border-[var(--border-soft)] bg-[var(--bg-primary)] p-3 flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="text-xs font-semibold text-[var(--text-primary)]">
                        {r.family} <span className="font-mono-code text-[var(--text-muted)]">({r.name})</span>
                      </div>
                      <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">{r.description}</div>
                      <div className="text-[10px] text-[var(--text-muted)] mt-1">
                        {r.size_label} • ~{r.ram_required_gb} GB RAM
                      </div>
                    </div>
                    <Button size="sm" variant="secondary" onClick={() => handlePull(r.name)} disabled={pulling}>
                      <Download className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-2">
                Recommended Embedding Models
              </div>
              <div className="space-y-2">
                {recommended.embedding.map((r) => (
                  <div
                    key={r.name}
                    className="rounded-lg border border-[var(--border-soft)] bg-[var(--bg-primary)] p-3 flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="text-xs font-semibold text-[var(--text-primary)]">
                        {r.family} <span className="font-mono-code text-[var(--text-muted)]">({r.name})</span>
                      </div>
                      <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">{r.description}</div>
                      <div className="text-[10px] text-[var(--text-muted)] mt-1">
                        {r.size_label} • {r.dimensions} dims
                      </div>
                    </div>
                    <Button size="sm" variant="secondary" onClick={() => handlePull(r.name)} disabled={pulling}>
                      <Download className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
};
