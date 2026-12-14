"""Pydantic request and response schemas for MNEMOSYNE API."""

from datetime import datetime
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


class LibraryCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    description: str = Field(default="", max_length=500)
    color: str = Field(default="#b8944f", max_length=32)


class LibraryUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    description: Optional[str] = Field(default=None, max_length=500)
    color: Optional[str] = Field(default=None, max_length=32)


class LibraryOut(BaseModel):
    id: str
    name: str
    description: str
    color: str
    document_count: int = 0
    chunk_count: int = 0
    created_at: datetime
    updated_at: datetime


class DocumentUpdate(BaseModel):
    library_id: Optional[str] = None


class DocumentOut(BaseModel):
    id: str
    original_filename: str
    file_type: str
    file_size: int
    file_hash: str
    library_id: str
    library_name: Optional[str] = None
    chunk_count: int
    page_count: int
    indexing_status: str
    error_message: Optional[str] = None
    embedding_model: Optional[str] = None
    metadata_json: Dict[str, Any] = Field(default_factory=dict)
    uploaded_at: datetime
    indexed_at: Optional[datetime] = None
    last_accessed_at: Optional[datetime] = None


class ModelSelectRequest(BaseModel):
    chat_model: Optional[str] = None
    embedding_model: Optional[str] = None


class ModelPullRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=128)


class ModelTestRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=128)
    prompt: str = Field(default="Reply with a brief greeting and confirm you are ready.")


class ConversationCreate(BaseModel):
    title: str = Field(default="New Conversation", max_length=255)
    library_ids: List[str] = Field(default_factory=list)


class ConversationUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=255)
    library_ids: Optional[List[str]] = None


class ChatRequest(BaseModel):
    conversation_id: Optional[str] = None
    message: str = Field(..., min_length=1)
    library_ids: Optional[List[str]] = None
    regenerate: bool = False


class SearchRequest(BaseModel):
    query: str = Field(..., min_length=1)
    mode: str = Field(default="hybrid", pattern="^(dense|keyword|hybrid)$")
    top_k: Optional[int] = Field(default=None, ge=1, le=50)
    similarity_threshold: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    dense_weight: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    reranking_enabled: Optional[bool] = None
    library_ids: Optional[List[str]] = None
    document_ids: Optional[List[str]] = None
    file_types: Optional[List[str]] = None


class SettingsUpdateRequest(BaseModel):
    settings: Dict[str, Any]


class RestoreRequest(BaseModel):
    filename: str = Field(..., min_length=1)
