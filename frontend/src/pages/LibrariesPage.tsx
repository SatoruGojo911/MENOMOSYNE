import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookMarked, Edit3, MessageSquare, Plus, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import type { Library } from '../types';
import { Badge, Button, Card, Input } from '../components/ui/primitives';

interface LibrariesPageProps {
  onChatWithLibrary: (libraryId: string) => void;
}

const PRESET_COLORS = ['#b8944f', '#8b7ec8', '#4f9d8a', '#c96f5b', '#5d86b8', '#9c6ba8'];

export const LibrariesPage: React.FC<LibrariesPageProps> = ({ onChatWithLibrary }) => {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState(PRESET_COLORS[0]);
  const [editing, setEditing] = useState<Library | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { data } = useQuery({
    queryKey: ['libraries'],
    queryFn: api.listLibraries,
  });

  const createMut = useMutation({
    mutationFn: api.createLibrary,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['libraries'] });
      qc.invalidateQueries({ queryKey: ['system-status'] });
      setName('');
      setDescription('');
      setErrorMsg(null);
    },
    onError: (err: Error) => setErrorMsg(err.message),
  });

  const updateMut = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: { name: string; description: string; color: string } }) =>
      api.updateLibrary(id, payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['libraries'] });
      setEditing(null);
      setErrorMsg(null);
    },
    onError: (err: Error) => setErrorMsg(err.message),
  });

  const deleteMut = useMutation({
    mutationFn: api.deleteLibrary,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['libraries'] });
      qc.invalidateQueries({ queryKey: ['documents'] });
      qc.invalidateQueries({ queryKey: ['system-status'] });
      setErrorMsg(null);
    },
    onError: (err: Error) => setErrorMsg(err.message),
  });

  const libraries = data?.libraries || [];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    if (editing) {
      updateMut.mutate({ id: editing.id, payload: { name, description, color } });
    } else {
      createMut.mutate({ name, description, color });
    }
  };

  return (
    <div className="p-8 max-w-6xl mx-auto space-y-6">
      <div>
        <h1 className="font-serif-display text-3xl font-semibold text-[var(--text-primary)]">
          Knowledge Libraries
        </h1>
        <p className="text-sm text-[var(--text-secondary)] mt-1">
          Organize your archive into distinct domains so retrieval and conversations stay focused.
        </p>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-xs text-red-400">
          {errorMsg}
        </div>
      )}

      {/* Create / Edit Form */}
      <Card className="p-5">
        <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-4">
            <label className="block text-xs text-[var(--text-muted)] mb-1">Library Name</label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Research, Technical Documentation"
              required
            />
          </div>
          <div className="md:col-span-5">
            <label className="block text-xs text-[var(--text-muted)] mb-1">Description</label>
            <Input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional summary of this collection"
            />
          </div>
          <div className="md:col-span-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {PRESET_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  className={`w-5 h-5 rounded-full border-2 cursor-pointer ${
                    color === c ? 'border-[var(--text-primary)] scale-110' : 'border-transparent'
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
            <Button type="submit" size="md">
              <Plus className="w-4 h-4" />
              {editing ? 'Save' : 'Create'}
            </Button>
            {editing && (
              <Button
                type="button"
                variant="ghost"
                size="md"
                onClick={() => {
                  setEditing(null);
                  setName('');
                  setDescription('');
                }}
              >
                Cancel
              </Button>
            )}
          </div>
        </form>
      </Card>

      {/* Libraries Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {libraries.map((lib) => (
          <Card key={lib.id} className="p-5 flex flex-col justify-between space-y-4">
            <div>
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span
                    className="w-3 h-3 rounded-full shrink-0"
                    style={{ backgroundColor: lib.color }}
                  />
                  <h3 className="text-base font-semibold text-[var(--text-primary)]">{lib.name}</h3>
                </div>
                <BookMarked className="w-4 h-4 text-[var(--text-muted)]" />
              </div>
              <p className="text-xs text-[var(--text-secondary)] mt-2 min-h-[2.2rem]">
                {lib.description || 'No description provided.'}
              </p>
            </div>

            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <Badge tone="gold">{lib.document_count} documents</Badge>
                <Badge tone="neutral">{lib.chunk_count} chunks</Badge>
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-[var(--border-soft)]">
                <Button size="sm" variant="secondary" onClick={() => onChatWithLibrary(lib.id)}>
                  <MessageSquare className="w-3.5 h-3.5" />
                  Chat
                </Button>
                <div className="flex items-center gap-1">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setEditing(lib);
                      setName(lib.name);
                      setDescription(lib.description);
                      setColor(lib.color);
                    }}
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={libraries.length <= 1}
                    onClick={() => {
                      if (window.confirm(`Delete library "${lib.name}" and all its documents?`)) {
                        deleteMut.mutate(lib.id);
                      }
                    }}
                  >
                    <Trash2 className="w-3.5 h-3.5 text-red-400" />
                  </Button>
                </div>
              </div>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
};
