"""Persistent application & RAG configuration manager backed by SQLite."""

from typing import Any, Dict
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db.models import AppSetting, Library


DEFAULT_APP_SETTINGS: Dict[str, Any] = {
    # Models
    "chat_model": get_settings().DEFAULT_CHAT_MODEL,
    "embedding_model": get_settings().DEFAULT_EMBEDDING_MODEL,
    "embedding_dimension": 768,
    # Generation parameters (Apple Silicon 8-16GB friendly defaults)
    "context_length": 4096,
    "temperature": 0.2,
    "max_tokens": 1200,
    "timeout_seconds": 120,
    # Chunking
    "chunk_size": 800,
    "chunk_overlap": 120,
    "chunking_strategy": "recursive",  # recursive | markdown | fixed
    # Retrieval
    "retrieval_top_k": 6,
    "similarity_threshold": 0.25,
    "dense_weight": 0.65,
    "hybrid_search": True,
    "reranking_enabled": True,
    # Context & Grounding
    "max_context_chars": 12000,
    "context_assembly_strategy": "relevance",  # relevance | document_order | diverse
    "evidence_threshold": 0.28,
    # Ingestion
    "ocr_enabled": True,
    # UI
    "theme": "dark",
    "config_mode": "beginner",  # beginner | advanced
}


def get_all_settings(db: Session) -> Dict[str, Any]:
    """Return merged default and persisted settings."""
    merged = dict(DEFAULT_APP_SETTINGS)
    rows = db.query(AppSetting).all()
    for row in rows:
        merged[row.key] = row.value
    return merged


def get_setting(db: Session, key: str, default: Any = None) -> Any:
    """Get a single setting value."""
    row = db.query(AppSetting).filter(AppSetting.key == key).first()
    if row is not None:
        return row.value
    return DEFAULT_APP_SETTINGS.get(key, default)


def update_settings(db: Session, updates: Dict[str, Any]) -> Dict[str, Any]:
    """Persist multiple setting updates."""
    for key, value in updates.items():
        if key not in DEFAULT_APP_SETTINGS:
            continue
        row = db.query(AppSetting).filter(AppSetting.key == key).first()
        if row:
            row.value = value
        else:
            db.add(AppSetting(key=key, value=value))
    db.commit()
    return get_all_settings(db)


def ensure_default_library(db: Session) -> Library:
    """Ensure at least one default library ('Personal Knowledge') exists."""
    lib = db.query(Library).first()
    if not lib:
        lib = Library(
            name="Personal Knowledge",
            description="Default archive for personal notes, documents, and references.",
            color="#b8944f",
        )
        db.add(lib)
        db.commit()
        db.refresh(lib)
    return lib
