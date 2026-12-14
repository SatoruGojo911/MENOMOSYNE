import type {
  AppSettings,
  Conversation,
  DocumentItem,
  Library,
  OllamaModel,
  SearchResult,
  SystemStatus,
} from '../types';

const API_BASE = '/api';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(`${API_BASE}${path}`, {
    headers: {
      ...(init?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...init?.headers,
    },
    ...init,
  });
  if (!resp.ok) {
    let message = `HTTP ${resp.status}`;
    try {
      const data = await resp.json();
      message = data.detail || data.message || message;
    } catch {
      // ignore parse error
    }
    throw new Error(message);
  }
  return resp.json();
}

export const api = {
  getSystemStatus: () => request<SystemStatus>('/system/status'),

  // Libraries
  listLibraries: () => request<{ libraries: Library[] }>('/libraries'),
  createLibrary: (payload: { name: string; description: string; color: string }) =>
    request<Library>('/libraries', { method: 'POST', body: JSON.stringify(payload) }),
  updateLibrary: (id: string, payload: { name?: string; description?: string; color?: string }) =>
    request<Library>(`/libraries/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteLibrary: (id: string) => request<{ deleted: boolean }>(`/libraries/${id}`, { method: 'DELETE' }),

  // Documents
  listDocuments: (params?: { library_id?: string; file_type?: string; status?: string; search?: string }) => {
    const qs = new URLSearchParams();
    if (params?.library_id) qs.set('library_id', params.library_id);
    if (params?.file_type) qs.set('file_type', params.file_type);
    if (params?.status) qs.set('status', params.status);
    if (params?.search) qs.set('search', params.search);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ documents: DocumentItem[] }>(`/documents${suffix}`);
  },
  uploadDocuments: (files: File[], libraryId?: string, allowDuplicates = false) => {
    const form = new FormData();
    files.forEach((f) => form.append('files', f));
    if (libraryId) form.append('library_id', libraryId);
    form.append('allow_duplicates', String(allowDuplicates));
    return request<{
      uploaded: DocumentItem[];
      duplicates: Array<{ filename: string; existing_document_id: string; existing_filename: string }>;
      errors: Array<{ filename: string; error: string }>;
    }>('/documents/upload', { method: 'POST', body: form });
  },
  updateDocument: (id: string, payload: { library_id?: string }) =>
    request<DocumentItem>(`/documents/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteDocument: (id: string) => request<{ deleted: boolean }>(`/documents/${id}`, { method: 'DELETE' }),
  reindexDocument: (id: string) =>
    request<{ queued: boolean; job_id: string }>(`/documents/${id}/reindex`, { method: 'POST' }),
  getDocumentContent: (id: string) =>
    request<{
      document: DocumentItem;
      chunks: Array<{ id: string; chunk_index: number; page_number: number | null; content: string }>;
    }>(`/documents/${id}/content`),
  getDocumentFileUrl: (id: string) => `${API_BASE}/documents/${id}/file`,

  // Conversations & Chat
  listConversations: () => request<{ conversations: Conversation[] }>('/conversations'),
  createConversation: (payload: { title?: string; library_ids: string[] }) =>
    request<Conversation>('/conversations', { method: 'POST', body: JSON.stringify(payload) }),
  getConversation: (id: string) => request<Conversation>(`/conversations/${id}`),
  updateConversation: (id: string, payload: { title?: string; library_ids?: string[] }) =>
    request<Conversation>(`/conversations/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteConversation: (id: string) =>
    request<{ deleted: boolean }>(`/conversations/${id}`, { method: 'DELETE' }),

  // Search
  search: (payload: {
    query: string;
    mode: 'dense' | 'keyword' | 'hybrid';
    top_k?: number;
    similarity_threshold?: number;
    dense_weight?: number;
    reranking_enabled?: boolean;
    library_ids?: string[];
    document_ids?: string[];
    file_types?: string[];
  }) =>
    request<{ query: string; mode: string; count: number; results: SearchResult[] }>('/search', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Models
  listModels: () =>
    request<{
      ollama: { connected: boolean; version?: string; error?: string; url: string };
      installed: OllamaModel[];
      recommended: {
        chat: Array<{ name: string; family: string; size_label: string; ram_required_gb: number; description: string }>;
        embedding: Array<{
          name: string;
          family: string;
          size_label: string;
          dimensions: number;
          ram_required_gb: number;
          description: string;
        }>;
      };
      active: { chat_model: string; embedding_model: string; embedding_dimension: number };
    }>('/models'),
  selectModels: (payload: { chat_model?: string; embedding_model?: string }) =>
    request<{ active: { chat_model: string; embedding_model: string; embedding_dimension: number }; requires_reindex: boolean }>(
      '/models/select',
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  testModel: (payload: { name: string; prompt?: string }) =>
    request<{ model: string; type: string; response?: string; dimensions?: number; ok: boolean }>('/models/test', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Settings & Maintenance
  getSettings: () => request<{ settings: AppSettings }>('/settings'),
  updateSettings: (settings: Partial<AppSettings>) =>
    request<{ settings: AppSettings; requires_reindex: boolean }>('/settings', {
      method: 'PUT',
      body: JSON.stringify({ settings }),
    }),
  reindexAll: () =>
    request<{ queued_count: number; embedding_model: string; dimension: number }>('/reindex-all', {
      method: 'POST',
    }),
  createBackup: () => request<{ filename: string; size: number; created_at: string }>('/backup', { method: 'POST' }),
  listBackups: () => request<{ backups: Array<{ filename: string; size: number; created_at: string }> }>('/backups'),
  restoreBackup: (filename: string) =>
    request<{ restored: boolean; filename: string }>('/restore', {
      method: 'POST',
      body: JSON.stringify({ filename }),
    }),
};
