"""Health and system status endpoints for MNEMOSYNE."""

import platform
import psutil
from fastapi import APIRouter, Depends
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.settings_manager import get_all_settings
from app.db.database import get_db
from app.db.models import Conversation, Document, DocumentChunk, Library
from app.services.ollama_service import ollama_service
from app.services.qdrant_service import qdrant_service

router = APIRouter(tags=["System"])


@router.get("/health")
async def health_check():
    """Basic liveness check."""
    return {"status": "ok", "app": "MNEMOSYNE"}


@router.get("/system/status")
async def system_status(db: Session = Depends(get_db)):
    """Return real database statistics, Ollama status, Qdrant health, and recent activity."""
    app_cfg = get_settings()
    rag_cfg = get_all_settings(db)

    ollama_health = await ollama_service.check_health()
    qdrant_health = qdrant_service.get_health()

    total_documents = db.query(func.count(Document.id)).scalar() or 0
    indexed_documents = db.query(func.count(Document.id)).filter(Document.indexing_status == "indexed").scalar() or 0
    failed_documents = db.query(func.count(Document.id)).filter(Document.indexing_status == "failed").scalar() or 0
    processing_documents = db.query(func.count(Document.id)).filter(Document.indexing_status.in_(["pending", "processing"])).scalar() or 0
    total_chunks = db.query(func.count(DocumentChunk.id)).scalar() or 0
    total_libraries = db.query(func.count(Library.id)).scalar() or 0
    total_conversations = db.query(func.count(Conversation.id)).scalar() or 0

    recent_added = (
        db.query(Document)
        .order_by(Document.uploaded_at.desc())
        .limit(5)
        .all()
    )
    recent_accessed = (
        db.query(Document)
        .filter(Document.last_accessed_at.isnot(None))
        .order_by(Document.last_accessed_at.desc())
        .limit(5)
        .all()
    )
    recent_conversations = (
        db.query(Conversation)
        .order_by(Conversation.updated_at.desc())
        .limit(5)
        .all()
    )

    mem = psutil.virtual_memory()

    return {
        "app": app_cfg.APP_NAME,
        "version": app_cfg.APP_VERSION,
        "stats": {
            "total_documents": total_documents,
            "indexed_documents": indexed_documents,
            "failed_documents": failed_documents,
            "processing_documents": processing_documents,
            "total_chunks": total_chunks,
            "total_libraries": total_libraries,
            "total_conversations": total_conversations,
        },
        "ollama": ollama_health,
        "qdrant": qdrant_health,
        "active_models": {
            "chat_model": rag_cfg.get("chat_model"),
            "embedding_model": rag_cfg.get("embedding_model"),
            "embedding_dimension": rag_cfg.get("embedding_dimension"),
        },
        "hardware": {
            "architecture": platform.machine(),
            "system": platform.system(),
            "ram_total_gb": round(mem.total / (1024 ** 3), 1),
            "ram_available_gb": round(mem.available / (1024 ** 3), 1),
        },
        "recent_added_documents": [
            {
                "id": d.id,
                "original_filename": d.original_filename,
                "file_type": d.file_type,
                "indexing_status": d.indexing_status,
                "chunk_count": d.chunk_count,
                "uploaded_at": d.uploaded_at.isoformat(),
            }
            for d in recent_added
        ],
        "recent_accessed_documents": [
            {
                "id": d.id,
                "original_filename": d.original_filename,
                "file_type": d.file_type,
                "last_accessed_at": d.last_accessed_at.isoformat() if d.last_accessed_at else None,
            }
            for d in recent_accessed
        ],
        "recent_conversations": [
            {
                "id": c.id,
                "title": c.title,
                "updated_at": c.updated_at.isoformat(),
            }
            for c in recent_conversations
        ],
    }
