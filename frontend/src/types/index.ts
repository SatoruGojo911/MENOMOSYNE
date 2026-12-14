export type NavPage =
  | 'overview'
  | 'chat'
  | 'archive'
  | 'libraries'
  | 'search'
  | 'models'
  | 'rag-config'
  | 'settings';

export interface Library {
  id: string;
  name: string;
  description: string;
  color: string;
  document_count: number;
  chunk_count: number;
  created_at: string;
  updated_at: string;
}

export interface DocumentItem {
  id: string;
  original_filename: string;
  file_type: string;
  file_size: number;
  file_hash: string;
  library_id: string;
  library_name?: string | null;
  chunk_count: number;
  page_count: number;
  indexing_status: 'pending' | 'processing' | 'indexed' | 'failed';
  error_message?: string | null;
  embedding_model?: string | null;
  metadata_json: Record<string, unknown>;
  uploaded_at: string;
  indexed_at?: string | null;
  last_accessed_at?: string | null;
}

export interface Citation {
  index: number;
  chunk_id: string;
  document_id: string;
  library_id?: string | null;
  filename: string;
  file_type: string;
  page_number?: number | null;
  chunk_index?: number | null;
  score: number;
  excerpt: string;
  full_content: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  citations: Citation[];
  follow_ups: string[];
  model_used?: string | null;
  evidence_sufficient: boolean;
  created_at: string;
}

export interface Conversation {
  id: string;
  title: string;
  library_ids: string[];
  created_at: string;
  updated_at: string;
  messages?: ChatMessage[];
}

export interface SearchResult {
  chunk_id: string;
  score: number;
  dense_score?: number;
  keyword_score?: number;
  rerank_score?: number;
  document_id: string;
  library_id?: string;
  original_filename: string;
  file_type: string;
  page_number?: number | null;
  chunk_index?: number | null;
  content: string;
}

export interface OllamaModel {
  name: string;
  size: number;
  modified_at?: string;
  digest: string;
  family: string;
  parameter_size: string;
  quantization_level: string;
  type: 'chat' | 'embedding';
}

export interface SystemStatus {
  app: string;
  version: string;
  stats: {
    total_documents: number;
    indexed_documents: number;
    failed_documents: number;
    processing_documents: number;
    total_chunks: number;
    total_libraries: number;
    total_conversations: number;
  };
  ollama: {
    connected: boolean;
    version?: string;
    error?: string;
    url: string;
  };
  qdrant: {
    healthy: boolean;
    initialized?: boolean;
    points_count?: number;
    vector_size?: number | null;
    error?: string;
  };
  active_models: {
    chat_model: string;
    embedding_model: string;
    embedding_dimension: number;
  };
  hardware: {
    architecture: string;
    system: string;
    ram_total_gb: number;
    ram_available_gb: number;
  };
  recent_added_documents: Array<{
    id: string;
    original_filename: string;
    file_type: string;
    indexing_status: string;
    chunk_count: number;
    uploaded_at: string;
  }>;
  recent_accessed_documents: Array<{
    id: string;
    original_filename: string;
    file_type: string;
    last_accessed_at: string | null;
  }>;
  recent_conversations: Array<{
    id: string;
    title: string;
    updated_at: string;
  }>;
}

export interface AppSettings {
  chat_model: string;
  embedding_model: string;
  embedding_dimension: number;
  context_length: number;
  temperature: number;
  max_tokens: number;
  timeout_seconds: number;
  chunk_size: number;
  chunk_overlap: number;
  chunking_strategy: 'recursive' | 'markdown' | 'fixed';
  retrieval_top_k: number;
  similarity_threshold: number;
  dense_weight: number;
  hybrid_search: boolean;
  reranking_enabled: boolean;
  max_context_chars: number;
  context_assembly_strategy: 'relevance' | 'document_order' | 'diverse';
  evidence_threshold: number;
  ocr_enabled: boolean;
  theme: 'dark' | 'light';
  config_mode: 'beginner' | 'advanced';
}
