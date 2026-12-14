"""Application settings, RAG configuration, re-indexing, and backup/restore endpoints."""

import uuid
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from sqlalchemy.orm import Session

from app.core.settings_manager import get_all_settings, update_settings
from app.db.database import get_db
from app.db.models import Document, ProcessingJob
from app.schemas.api import RestoreRequest, SettingsUpdateRequest
from app.services.backup_service import create_backup, list_backups, restore_backup
from app.services.embedding_service import embedding_service
from app.services.ingestion_service import process_document_pipeline
from app.services.qdrant_service import qdrant_service

router = APIRouter(tags=["Settings & Maintenance"])


@router.get("/settings")
def get_settings_endpoint(db: Session = Depends(get_db)):
    """Return all current application & RAG configuration settings."""
    return {"settings": get_all_settings(db)}


@router.put("/settings")
async def update_settings_endpoint(payload: SettingsUpdateRequest, db: Session = Depends(get_db)):
    """Update application & RAG configuration settings."""
    before = get_all_settings(db)
    updates = dict(payload.settings)
    requires_reindex = False

    new_embed = updates.get("embedding_model")
    if new_embed and new_embed != before.get("embedding_model"):
        try:
            dim = await embedding_service.get_dimension(new_embed)
            updates["embedding_dimension"] = dim
        except Exception as exc:
            raise HTTPException(
                status_code=400,
                detail=f"Failed to probe embedding model '{new_embed}': {exc}",
            )
        requires_reindex = True

    for chunk_key in ("chunk_size", "chunk_overlap", "chunking_strategy"):
        if chunk_key in updates and updates[chunk_key] != before.get(chunk_key):
            requires_reindex = True

    updated = update_settings(db, updates)
    return {
        "settings": updated,
        "requires_reindex": requires_reindex,
    }


@router.post("/reindex-all")
async def reindex_all_documents(
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    """Controlled re-indexing of all documents (recreates Qdrant collection for active embedding dimension)."""
    settings = get_all_settings(db)
    embed_model = str(settings.get("embedding_model", "nomic-embed-text:latest"))
    try:
        dim = await embedding_service.get_dimension(embed_model)
    except Exception as exc:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot connect to embedding model '{embed_model}': {exc}",
        )

    update_settings(db, {"embedding_dimension": dim})
    qdrant_service.recreate_collection(vector_size=dim)

    docs = db.query(Document).all()
    queued_ids = []
    for doc in docs:
        doc.indexing_status = "pending"
        job = ProcessingJob(
            id=str(uuid.uuid4()),
            document_id=doc.id,
            job_type="reindex",
            status="pending",
            progress=0,
            message="Queued for full archive re-index",
        )
        db.add(job)
        db.commit()
        background_tasks.add_task(process_document_pipeline, doc.id, job.id)
        queued_ids.append(doc.id)

    return {"queued_count": len(queued_ids), "embedding_model": embed_model, "dimension": dim}


@router.post("/backup")
def trigger_backup():
    """Create a local backup zip of SQLite, Qdrant, and original files."""
    try:
        return create_backup()
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Backup failed: {exc}")


@router.get("/backups")
def get_backups():
    """List available local backups."""
    return {"backups": list_backups()}


@router.post("/restore")
def trigger_restore(payload: RestoreRequest):
    """Restore MNEMOSYNE state from a local backup archive."""
    try:
        return restore_backup(payload.filename)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Restore failed: {exc}")
