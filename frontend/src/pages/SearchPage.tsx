import React, { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Eye, Search as SearchIcon, SlidersHorizontal } from 'lucide-react';
import { api } from '../api/client';
import type { SearchResult } from '../types';
import { Badge, Button, Card, Input, Select } from '../components/ui/primitives';

interface SearchPageProps {
  onPreviewDocument: (docId: string, page?: number | null, highlight?: string | null) => void;
}

export const SearchPage: React.FC<SearchPageProps> = ({ onPreviewDocument }) => {
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState<'hybrid' | 'dense' | 'keyword'>('hybrid');
  const [libraryId, setLibraryId] = useState('');
  const [fileType, setFileType] = useState('');
  const [topK, setTopK] = useState(8);
  const [threshold, setThreshold] = useState(0.2);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const { data: libData } = useQuery({ queryKey: ['libraries'], queryFn: api.listLibraries });
  const libraries = libData?.libraries || [];

  const searchMut = useMutation({
    mutationFn: () =>
      api.search({
        query,
        mode,
        top_k: topK,
        similarity_threshold: threshold,
        library_ids: libraryId ? [libraryId] : undefined,
        file_types: fileType ? [fileType] : undefined,
      }),
  });

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    searchMut.mutate();
  };

  const results: SearchResult[] = searchMut.data?.results || [];

  return (
    <div className="p-8 max-w-6xl mx-auto space-y-6">
      <div>
        <h1 className="font-serif-display text-3xl font-semibold text-[var(--text-primary)]">
          Semantic Search
        </h1>
        <p className="text-sm text-[var(--text-secondary)] mt-1">
          Search across your archive using dense embeddings, BM25 keywords, or hybrid fusion.
        </p>
      </div>

      <Card className="p-5 space-y-4">
        <form onSubmit={handleSearch} className="flex flex-wrap gap-3">
          <div className="relative flex-1 min-w-[260px]">
            <SearchIcon className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search concepts, quotes, or exact terms..."
              className="pl-9"
            />
          </div>
          <Select value={mode} onChange={(e) => setMode(e.target.value as 'hybrid' | 'dense' | 'keyword')}>
            <option value="hybrid">Hybrid (Dense + Keyword)</option>
            <option value="dense">Dense Semantic</option>
            <option value="keyword">Keyword (BM25)</option>
          </Select>
          <Select value={libraryId} onChange={(e) => setLibraryId(e.target.value)}>
            <option value="">All Libraries</option>
            {libraries.map((lib) => (
              <option key={lib.id} value={lib.id}>
                {lib.name}
              </option>
            ))}
          </Select>
          <Button type="submit" disabled={searchMut.isPending}>
            {searchMut.isPending ? 'Searching...' : 'Search'}
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => setShowAdvanced((s) => !s)}
          >
            <SlidersHorizontal className="w-4 h-4" />
          </Button>
        </form>

        {showAdvanced && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t border-[var(--border-soft)] text-xs">
            <div>
              <label className="block text-[var(--text-muted)] mb-1">File Type Filter</label>
              <Select value={fileType} onChange={(e) => setFileType(e.target.value)} className="w-full">
                <option value="">All File Types</option>
                <option value="pdf">PDF</option>
                <option value="docx">DOCX</option>
                <option value="markdown">Markdown</option>
                <option value="txt">TXT</option>
                <option value="csv">CSV</option>
                <option value="xlsx">XLSX</option>
                <option value="pptx">PPTX</option>
                <option value="html">HTML</option>
              </Select>
            </div>
            <div>
              <label className="block text-[var(--text-muted)] mb-1">Top-K Results: {topK}</label>
              <input
                type="range"
                min={1}
                max={25}
                value={topK}
                onChange={(e) => setTopK(Number(e.target.value))}
                className="w-full accent-[var(--accent-gold)]"
              />
            </div>
            <div>
              <label className="block text-[var(--text-muted)] mb-1">
                Similarity Threshold: {threshold.toFixed(2)}
              </label>
              <input
                type="range"
                min={0}
                max={0.85}
                step={0.05}
                value={threshold}
                onChange={(e) => setThreshold(Number(e.target.value))}
                className="w-full accent-[var(--accent-gold)]"
              />
            </div>
          </div>
        )}
      </Card>

      {searchMut.isError && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-4 text-xs text-red-400">
          {(searchMut.error as Error).message}
        </div>
      )}

      {searchMut.isSuccess && (
        <div className="space-y-3">
          <div className="text-xs text-[var(--text-muted)]">
            Found {results.length} matching excerpt(s) in {searchMut.data.mode} mode
          </div>
          {results.map((item) => (
            <Card key={item.chunk_id} className="p-5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-[var(--text-primary)]">
                    {item.original_filename}
                  </span>
                  <Badge tone="gold">{item.file_type.toUpperCase()}</Badge>
                  {item.page_number && <Badge tone="neutral">Page {item.page_number}</Badge>}
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone="lavender">Score {(item.score * 100).toFixed(0)}%</Badge>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => onPreviewDocument(item.document_id, item.page_number, item.content)}
                  >
                    <Eye className="w-3.5 h-3.5" />
                    Preview
                  </Button>
                </div>
              </div>
              <p className="text-sm text-[var(--text-secondary)] leading-relaxed whitespace-pre-wrap">
                {item.content}
              </p>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
};
