"""Document Archive management, upload, preview, and indexing endpoints."""

import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import List, Optional
from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.settings_manager import ensure_default_library
from app.db.database import get_db
from app.db.models import Document, DocumentChunk, Library, ProcessingJob
from app.schemas.api import DocumentUpdate
from app.services.document_processor import (
    compute_sha256,
    sanitize_filename,
    validate_file_extension,
)
from app.services.ingestion_service import process_document_pipeline
from app.services.qdrant_service import qdrant_service

router = APIRouter(prefix="/documents", tags=["Documents"])


def _doc_to_dict(doc: Document, lib_name: Optional[str] = None) -> dict:
    return {
        "id": doc.id,
        "original_filename": doc.original_filename,
        "file_type": doc.file_type,
        "file_size": doc.file_size,
        "file_hash": doc.file_hash,
        "library_id": doc.library_id,
        "library_name": lib_name or (doc.library.name if doc.library else None),
        "chunk_count": doc.chunk_count,
        "page_count": doc.page_count,
        "indexing_status": doc.indexing_status,
        "error_message": doc.error_message,
        "embedding_model": doc.embedding_model,
        "metadata_json": doc.metadata_json or {},
        "uploaded_at": doc.uploaded_at.isoformat(),
        "indexed_at": doc.indexed_at.isoformat() if doc.indexed_at else None,
        "last_accessed_at": doc.last_accessed_at.isoformat() if doc.last_accessed_at else None,
    }


@router.post("/upload", status_code=201)
async def upload_documents(
    background_tasks: BackgroundTasks,
    files: List[UploadFile] = File(...),
    library_id: Optional[str] = Form(default=None),
    allow_duplicates: bool = Form(default=False),
    db: Session = Depends(get_db),
):
    """Upload one or more documents, detect duplicates, and queue local indexing."""
    cfg = get_settings()
    cfg.ensure_directories()

    if library_id:
        lib = db.query(Library).filter(Library.id == library_id).first()
        if not lib:
            raise HTTPException(status_code=404, detail="Target library not found")
    else:
        lib = ensure_default_library(db)

    max_bytes = cfg.UPLOAD_MAX_SIZE_MB * 1024 * 1024
    uploaded = []
    skipped_duplicates = []
    errors = []

    for upload in files:
        orig_name = sanitize_filename(upload.filename or "untitled")
        try:
            file_type = validate_file_extension(orig_name)
        except ValueError as exc:
            errors.append({"filename": orig_name, "error": str(exc)})
            continue

        content = await upload.read()
        file_size = len(content)
        if file_size == 0:
            errors.append({"filename": orig_name, "error": "File is empty."})
            continue
        if file_size > max_bytes:
            errors.append({
                "filename": orig_name,
                "error": f"File exceeds maximum size limit of {cfg.UPLOAD_MAX_SIZE_MB} MB.",
            })
            continue

        doc_id = str(uuid.uuid4())
        dest_path = (cfg.uploads_path / f"{doc_id}_{orig_name}").resolve()
        if dest_path.parent != cfg.uploads_path.resolve():
            errors.append({"filename": orig_name, "error": "Invalid file path."})
            continue

        dest_path.write_bytes(content)
        file_hash = compute_sha256(dest_path)

        if not allow_duplicates:
            dup = db.query(Document).filter(Document.file_hash == file_hash).first()
            if dup:
                dest_path.unlink(missing_ok=True)
                skipped_duplicates.append({
                    "filename": orig_name,
                    "existing_document_id": dup.id,
                    "existing_filename": dup.original_filename,
                })
                continue

        doc = Document(
            id=doc_id,
            original_filename=orig_name,
            file_type=file_type,
            file_size=file_size,
            file_hash=file_hash,
            source_path=str(dest_path),
            library_id=lib.id,
            indexing_status="pending",
        )
        job = ProcessingJob(
            id=str(uuid.uuid4()),
            document_id=doc_id,
            job_type="ingest",
            status="pending",
            progress=0,
            message="Queued for indexing",
        )
        db.add(doc)
        db.add(job)
        db.commit()
        db.refresh(doc)

        background_tasks.add_task(process_document_pipeline, doc.id, job.id)
        uploaded.append(_doc_to_dict(doc, lib.name))

    return {
        "uploaded": uploaded,
        "duplicates": skipped_duplicates,
        "errors": errors,
    }


@router.get("")
def list_documents(
    library_id: Optional[str] = Query(default=None),
    file_type: Optional[str] = Query(default=None),
    status: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
):
    """List documents with optional filtering by library, file type, status, and filename."""
    q = db.query(Document)
    if library_id:
        q = q.filter(Document.library_id == library_id)
    if file_type:
        q = q.filter(Document.file_type == file_type)
    if status:
        q = q.filter(Document.indexing_status == status)
    if search:
        q = q.filter(Document.original_filename.ilike(f"%{search.strip()}%"))

    docs = q.order_by(Document.uploaded_at.desc()).all()
    return {"documents": [_doc_to_dict(d) for d in docs]}


@router.get("/{document_id}")
def get_document(document_id: str, db: Session = Depends(get_db)):
    """Get document metadata and latest processing job."""
    doc = db.query(Document).filter(Document.id == document_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    latest_job = (
        db.query(ProcessingJob)
        .filter(ProcessingJob.document_id == document_id)
        .order_by(ProcessingJob.created_at.desc())
        .first()
    )
    res = _doc_to_dict(doc)
    res["latest_job"] = (
        {
            "id": latest_job.id,
            "status": latest_job.status,
            "progress": latest_job.progress,
            "message": latest_job.message,
        }
        if latest_job
        else None
    )
    return res


@router.get("/{document_id}/file")
def get_document_file(document_id: str, db: Session = Depends(get_db)):
    """Serve the original managed file for preview or download."""
    doc = db.query(Document).filter(Document.id == document_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    path = Path(doc.source_path)
    if not path.exists():
        raise HTTPException(status_code=404, detail="Original file not found on disk")

    doc.last_accessed_at = datetime.now(timezone.utc)
    db.commit()

    media_types = {
        "pdf": "application/pdf",
        "html": "text/html",
        "txt": "text/plain",
        "markdown": "text/markdown",
        "csv": "text/csv",
    }
    return FileResponse(
        path=str(path),
        filename=doc.original_filename,
        media_type=media_types.get(doc.file_type, "application/octet-stream"),
        content_disposition_type="inline",
    )


@router.get("/{document_id}/content")
def get_document_content(document_id: str, db: Session = Depends(get_db)):
    """Return extracted chunks ordered by chunk_index for text preview and in-doc search."""
    doc = db.query(Document).filter(Document.id == document_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")

    doc.last_accessed_at = datetime.now(timezone.utc)
    db.commit()

    chunks = (
        db.query(DocumentChunk)
        .filter(DocumentChunk.document_id == document_id)
        .order_by(DocumentChunk.chunk_index.asc())
        .all()
    )
    return {
        "document": _doc_to_dict(doc),
        "chunks": [
            {
                "id": c.id,
                "chunk_index": c.chunk_index,
                "page_number": c.page_number,
                "content": c.content,
            }
            for c in chunks
        ],
    }


@router.put("/{document_id}")
def update_document(document_id: str, payload: DocumentUpdate, db: Session = Depends(get_db)):
    """Move document to another library (updates SQLite and Qdrant metadata)."""
    doc = db.query(Document).filter(Document.id == document_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")

    if payload.library_id is not None:
        lib = db.query(Library).filter(Library.id == payload.library_id).first()
        if not lib:
            raise HTTPException(status_code=404, detail="Target library not found")
        doc.library_id = lib.id
        db.query(DocumentChunk).filter(DocumentChunk.document_id == doc.id).update(
            {"library_id": lib.id}, synchronize_session=False
        )
        qdrant_service.update_document_library(doc.id, lib.id)
        db.commit()
        db.refresh(doc)

    return _doc_to_dict(doc)


@router.delete("/{document_id}")
def delete_document(document_id: str, db: Session = Depends(get_db)):
    """Delete a document's vectors from Qdrant, records from SQLite, and original file from disk."""
    doc = db.query(Document).filter(Document.id == document_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")

    qdrant_service.delete_document_vectors(doc.id)
    file_path = Path(doc.source_path)
    if file_path.exists():
        file_path.unlink(missing_ok=True)

    db.delete(doc)
    db.commit()
    return {"deleted": True, "id": document_id}


@router.post("/{document_id}/reindex")
async def reindex_document(
    document_id: str,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    """Queue a document for re-indexing."""
    doc = db.query(Document).filter(Document.id == document_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")

    job = ProcessingJob(
        id=str(uuid.uuid4()),
        document_id=doc.id,
        job_type="reindex",
        status="pending",
        progress=0,
        message="Queued for re-indexing",
    )
    doc.indexing_status = "pending"
    db.add(job)
    db.commit()

    background_tasks.add_task(process_document_pipeline, doc.id, job.id)
    return {"queued": True, "document_id": doc.id, "job_id": job.id}


@router.get("/{document_id}/status")
def get_document_status(document_id: str, db: Session = Depends(get_db)):
    """Return current indexing status and job progress for a document."""
    doc = db.query(Document).filter(Document.id == document_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    latest_job = (
        db.query(ProcessingJob)
        .filter(ProcessingJob.document_id == document_id)
        .order_by(ProcessingJob.created_at.desc())
        .first()
    )
    return {
        "document_id": doc.id,
        "indexing_status": doc.indexing_status,
        "chunk_count": doc.chunk_count,
        "error_message": doc.error_message,
        "job": (
            {
                "id": latest_job.id,
                "status": latest_job.status,
                "progress": latest_job.progress,
                "message": latest_job.message,
            }
            if latest_job
            else None
        ),
    }
