import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArchiveRestore, Download, Moon, ShieldCheck, Sun } from 'lucide-react';
import { api } from '../api/client';
import { Badge, Button, Card } from '../components/ui/primitives';

interface SettingsPageProps {
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({ theme, onToggleTheme }) => {
  const qc = useQueryClient();
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const { data: backupsData } = useQuery({
    queryKey: ['backups'],
    queryFn: api.listBackups,
  });

  const backupMut = useMutation({
    mutationFn: api.createBackup,
    onSuccess: (res) => {
      setStatusMsg(`Backup created: ${res.filename} (${(res.size / 1024).toFixed(1)} KB)`);
      qc.invalidateQueries({ queryKey: ['backups'] });
    },
    onError: (err: Error) => setStatusMsg(`Backup failed: ${err.message}`),
  });

  const restoreMut = useMutation({
    mutationFn: api.restoreBackup,
    onSuccess: (res) => {
      setStatusMsg(`Restored archive from ${res.filename}. Refreshing data...`);
      qc.invalidateQueries();
    },
    onError: (err: Error) => setStatusMsg(`Restore failed: ${err.message}`),
  });

  const backups = backupsData?.backups || [];

  return (
    <div className="p-8 max-w-4xl mx-auto space-y-6">
      <div>
        <h1 className="font-serif-display text-3xl font-semibold text-[var(--text-primary)]">
          Settings &amp; Backup
        </h1>
        <p className="text-sm text-[var(--text-secondary)] mt-1">
          Appearance, local privacy guarantees, and archive backup &amp; restoration.
        </p>
      </div>

      {statusMsg && (
        <div className="rounded-lg border border-[var(--accent-gold)]/40 bg-[var(--accent-gold-soft)] px-4 py-2.5 text-xs text-[var(--text-primary)]">
          {statusMsg}
        </div>
      )}

      {/* Appearance */}
      <Card className="p-5 flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">Interface Theme</h3>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Switch between Deep Navy (Dark) and Warm Ivory (Light) themes.
          </p>
        </div>
        <Button variant="secondary" onClick={onToggleTheme}>
          {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          {theme === 'dark' ? 'Switch to Light' : 'Switch to Dark'}
        </Button>
      </Card>

      {/* Privacy */}
      <Card className="p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            Privacy &amp; Local Security
          </div>
          <Badge tone="green">Offline-Ready</Badge>
        </div>
        <ul className="text-xs text-[var(--text-secondary)] space-y-1.5 list-disc pl-5">
          <li>All LLM inference and embeddings run locally via Ollama on 127.0.0.1.</li>
          <li>All vectors are persisted locally in Qdrant; metadata and history in SQLite.</li>
          <li>Zero cloud AI APIs, zero telemetry, and zero automatic external uploads.</li>
          <li>Internet is only required when downloading new Ollama models or installing updates.</li>
        </ul>
      </Card>

      {/* Backup & Restore */}
      <Card className="p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">Backup &amp; Restore</h3>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              Snapshot SQLite database, Qdrant vectors, and all original uploaded files into a local zip archive.
            </p>
          </div>
          <Button onClick={() => backupMut.mutate()} disabled={backupMut.isPending}>
            <Download className="w-4 h-4" />
            {backupMut.isPending ? 'Creating...' : 'Create Backup'}
          </Button>
        </div>

        {backups.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">No backups created yet.</p>
        ) : (
          <div className="space-y-2">
            {backups.map((b) => (
              <div
                key={b.filename}
                className="flex items-center justify-between rounded-lg border border-[var(--border-soft)] bg-[var(--bg-primary)] px-3.5 py-2.5"
              >
                <div>
                  <div className="text-xs font-mono-code text-[var(--text-primary)]">{b.filename}</div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    {(b.size / 1024).toFixed(1)} KB • {new Date(b.created_at).toLocaleString()}
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={restoreMut.isPending}
                  onClick={() => {
                    if (
                      window.confirm(
                        `Restore archive from "${b.filename}"? This will replace current documents, vectors, and conversations.`
                      )
                    ) {
                      restoreMut.mutate(b.filename);
                    }
                  }}
                >
                  <ArchiveRestore className="w-3.5 h-3.5" />
                  Restore
                </Button>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
};
