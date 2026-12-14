import React, { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  FolderUp,
  Loader2,
  RefreshCw,
  Search,
  Trash2,
  UploadCloud,
  XCircle,
} from 'lucide-react';
import { api } from '../api/client';
import type { DocumentItem } from '../types';
import { Badge, Button, Card, Input, Select } from '../components/ui/primitives';

interface ArchivePageProps {
  onPreviewDocument: (docId: string) => void;
}

const ACCEPTED_EXT = '.pdf,.docx,.txt,.md,.markdown,.csv,.xlsx,.pptx,.html,.htm';

export const ArchivePage: React.FC<ArchivePageProps> = ({ onPreviewDocument }) => {
  const qc = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  const [selectedLibraryId, setSelectedLibraryId] = useState<string>('');
  const [filterLibraryId, setFilterLibraryId] = useState<string>('');
  const [filterType, setFilterType] = useState<string>('');
  const [filterStatus, setFilterStatus] = useState<string>('');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [dragOver, setDragOver] = useState(false);
  const [uploadReport, setUploadReport] = useState<{
    uploaded: number;
    duplicates: Array<{ filename: string; existing_filename: string }>;
    errors: Array<{ filename: string; error: string }>;
  } | null>(null);

  const { data: libData } = useQuery({
    queryKey: ['libraries'],
    queryFn: api.listLibraries,
  });
  const libraries = libData?.libraries || [];

  const { data: docData, isLoading } = useQuery({
    queryKey: ['documents', filterLibraryId, filterType, filterStatus, searchTerm],
    queryFn: () =>
      api.listDocuments({
        library_id: filterLibraryId || undefined,
        file_type: filterType || undefined,
        status: filterStatus || undefined,
        search: searchTerm || undefined,
      }),
    refetchInterval: (query) => {
      const docs = query.state.data?.documents || [];
      return docs.some((d) => d.indexing_status === 'pending' || d.indexing_status === 'processing')
        ? 2000
        : false;
    },
  });

  const uploadMut = useMutation({
    mutationFn: ({ files, allowDuplicates }: { files: File[]; allowDuplicates?: boolean }) =>
      api.uploadDocuments(files, selectedLibraryId || libraries[0]?.id, allowDuplicates),
    onSuccess: (res) => {
      setUploadReport({
        uploaded: res.uploaded.length,
        duplicates: res.duplicates,
        errors: res.errors,
      });
      qc.invalidateQueries({ queryKey: ['documents'] });
      qc.invalidateQueries({ queryKey: ['libraries'] });
      qc.invalidateQueries({ queryKey: ['system-status'] });
    },
  });

  const moveMut = useMutation({
    mutationFn: ({ id, library_id }: { id: string; library_id: string }) =>
      api.updateDocument(id, { library_id }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['documents'] });
      qc.invalidateQueries({ queryKey: ['libraries'] });
    },
  });

  const reindexMut = useMutation({
    mutationFn: api.reindexDocument,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['documents'] }),
  });

  const deleteMut = useMutation({
    mutationFn: api.deleteDocument,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['documents'] });
      qc.invalidateQueries({ queryKey: ['libraries'] });
      qc.invalidateQueries({ queryKey: ['system-status'] });
    },
  });

  const handleFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    uploadMut.mutate({ files });
  };

  const documents = docData?.documents || [];

  const statusBadge = (doc: DocumentItem) => {
    if (doc.indexing_status === 'indexed') {
      return (
        <Badge tone="green">
          <CheckCircle2 className="w-3 h-3" /> Indexed
        </Badge>
      );
    }
    if (doc.indexing_status === 'failed') {
      return (
        <Badge tone="red" title={doc.error_message || 'Processing failed'}>
          <XCircle className="w-3 h-3" /> Failed
        </Badge>
      );
    }
    return (
      <Badge tone="gold">
        <Loader2 className="w-3 h-3 animate-spin" /> {doc.indexing_status}
      </Badge>
    );
  };

  return (
    <div className="p-8 max-w-7xl mx-auto space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-serif-display text-3xl font-semibold text-[var(--text-primary)]">
            The Archive
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            Preserve, inspect, and index your local documents (PDF, DOCX, Markdown, TXT, CSV, XLSX, PPTX, HTML).
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Select
            value={selectedLibraryId || libraries[0]?.id || ''}
            onChange={(e) => setSelectedLibraryId(e.target.value)}
            aria-label="Target Library"
          >
            {libraries.map((lib) => (
              <option key={lib.id} value={lib.id}>
                Upload to: {lib.name}
              </option>
            ))}
          </Select>
          <Button variant="secondary" onClick={() => folderInputRef.current?.click()}>
            <FolderUp className="w-4 h-4" />
            Folder
          </Button>
          <Button variant="primary" onClick={() => fileInputRef.current?.click()}>
            <UploadCloud className="w-4 h-4" />
            Select Files
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={ACCEPTED_EXT}
            className="hidden"
            onChange={(e) => handleFiles(e.target.files)}
          />
          <input
            ref={folderInputRef}
            type="file"
            multiple
            // @ts-expect-error webkitdirectory is supported in Chromium/Safari/Electron
            webkitdirectory=""
            className="hidden"
            onChange={(e) => handleFiles(e.target.files)}
          />
        </div>
      </div>

      {/* Drop Zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          handleFiles(e.dataTransfer.files);
        }}
        onClick={() => fileInputRef.current?.click()}
        className={`rounded-xl border-2 border-dashed p-6 text-center cursor-pointer transition ${
          dragOver
            ? 'border-[var(--accent-gold)] bg-[var(--accent-gold-soft)]'
            : 'border-[var(--border-soft)] bg-[var(--bg-surface)] hover:border-[var(--accent-gold)]/50'
        }`}
      >
        <UploadCloud className="w-7 h-7 text-[var(--accent-gold)] mx-auto mb-2" />
        <p className="text-sm font-medium text-[var(--text-primary)]">
          {uploadMut.isPending ? 'Uploading and queuing documents...' : 'Drag and drop files here, or click to browse'}
        </p>
        <p className="text-xs text-[var(--text-muted)] mt-1">
          Original files are preserved locally. Scanned PDFs automatically run local OCR.
        </p>
      </div>

      {/* Upload Feedback */}
      {uploadReport && (
        <Card className="p-4 space-y-2 border-[var(--accent-gold)]/40">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-[var(--text-primary)]">
              Upload summary: {uploadReport.uploaded} queued for indexing
            </span>
            <button
              onClick={() => setUploadReport(null)}
              className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              Dismiss
            </button>
          </div>
          {uploadReport.duplicates.length > 0 && (
            <div className="text-xs text-amber-400 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                Skipped {uploadReport.duplicates.length} duplicate(s):{' '}
                {uploadReport.duplicates.map((d) => `${d.filename} (matches ${d.existing_filename})`).join(', ')}
              </div>
            </div>
          )}
          {uploadReport.errors.length > 0 && (
            <div className="text-xs text-red-400">
              Errors: {uploadReport.errors.map((e) => `${e.filename}: ${e.error}`).join('; ')}
            </div>
          )}
        </Card>
      )}

      {/* Filters */}
      <Card className="p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Filter by filename..."
            className="pl-9"
          />
        </div>
        <Select value={filterLibraryId} onChange={(e) => setFilterLibraryId(e.target.value)}>
          <option value="">All Libraries</option>
          {libraries.map((lib) => (
            <option key={lib.id} value={lib.id}>
              {lib.name}
            </option>
          ))}
        </Select>
        <Select value={filterType} onChange={(e) => setFilterType(e.target.value)}>
          <option value="">All Types</option>
          <option value="pdf">PDF</option>
          <option value="docx">DOCX</option>
          <option value="markdown">Markdown</option>
          <option value="txt">TXT</option>
          <option value="csv">CSV</option>
          <option value="xlsx">XLSX</option>
          <option value="pptx">PPTX</option>
          <option value="html">HTML</option>
        </Select>
        <Select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)}>
          <option value="">All Statuses</option>
          <option value="indexed">Indexed</option>
          <option value="processing">Processing</option>
          <option value="failed">Failed</option>
        </Select>
      </Card>

      {/* Documents Table */}
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[var(--border-soft)] bg-[var(--bg-elevated)]/60 text-xs text-[var(--text-muted)] uppercase">
              <tr>
                <th className="px-4 py-3 font-medium">Document</th>
                <th className="px-4 py-3 font-medium">Library</th>
                <th className="px-4 py-3 font-medium">Type / Size</th>
                <th className="px-4 py-3 font-medium">Chunks</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-soft)]">
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-xs text-[var(--text-muted)]">
                    Loading archive...
                  </td>
                </tr>
              ) : documents.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-xs text-[var(--text-muted)]">
                    No documents match your filters.
                  </td>
                </tr>
              ) : (
                documents.map((doc) => (
                  <tr key={doc.id} className="hover:bg-[var(--bg-elevated)]/30">
                    <td className="px-4 py-3">
                      <div className="font-medium text-[var(--text-primary)]">{doc.original_filename}</div>
                      {doc.error_message && (
                        <div className="text-xs text-red-400 mt-0.5">{doc.error_message}</div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <Select
                        value={doc.library_id}
                        onChange={(e) => moveMut.mutate({ id: doc.id, library_id: e.target.value })}
                        className="py-1 text-xs"
                      >
                        {libraries.map((lib) => (
                          <option key={lib.id} value={lib.id}>
                            {lib.name}
                          </option>
                        ))}
                      </Select>
                    </td>
                    <td className="px-4 py-3 text-xs text-[var(--text-secondary)]">
                      {doc.file_type.toUpperCase()} • {(doc.file_size / 1024).toFixed(1)} KB
                    </td>
                    <td className="px-4 py-3 font-mono-code text-xs text-[var(--text-secondary)]">
                      {doc.chunk_count}
                    </td>
                    <td className="px-4 py-3">{statusBadge(doc)}</td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          title="Preview document"
                          onClick={() => onPreviewDocument(doc.id)}
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          title="Re-index document"
                          onClick={() => reindexMut.mutate(doc.id)}
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          title="Delete document"
                          onClick={() => {
                            if (
                              window.confirm(
                                `Permanently delete "${doc.original_filename}", its vectors, and original file?`
                              )
                            ) {
                              deleteMut.mutate(doc.id);
                            }
                          }}
                        >
                          <Trash2 className="w-3.5 h-3.5 text-red-400" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};
