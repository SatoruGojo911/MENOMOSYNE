"""End-to-end document ingestion and re-indexing pipeline for MNEMOSYNE."""

import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional
from sqlalchemy.orm import Session

from app.core.logging import logger
from app.core.settings_manager import get_all_settings
from app.db.database import get_db_context
from app.db.models import Document, DocumentChunk, ProcessingJob
from app.services.chunking_service import chunk_pages
from app.services.document_processor import extract_document
from app.services.embedding_service import embedding_service
from app.services.qdrant_service import qdrant_service


def _update_job(
    db: Session,
    job: Optional[ProcessingJob],
    status: str,
    progress: int,
    message: str,
) -> None:
    if job is not None:
        job.status = status
        job.progress = progress
        job.message = message
        db.commit()


async def process_document_pipeline(document_id: str, job_id: Optional[str] = None) -> None:
    """Run the full extraction, chunking, embedding, and Qdrant indexing pipeline."""
    with get_db_context() as db:
        doc = db.query(Document).filter(Document.id == document_id).first()
        if not doc:
            logger.error(f"Ingestion aborted: document {document_id} not found")
            return

        job = db.query(ProcessingJob).filter(ProcessingJob.id == job_id).first() if job_id else None
        settings = get_all_settings(db)

        try:
            doc.indexing_status = "processing"
            doc.error_message = None
            db.commit()
            _update_job(db, job, "processing", 10, "Extracting text and metadata...")

            file_path = Path(doc.source_path)
            if not file_path.exists():
                raise FileNotFoundError(f"Original file missing at {file_path}")

            extraction = extract_document(
                file_path=file_path,
                file_type=doc.file_type,
                ocr_enabled=bool(settings.get("ocr_enabled", True)),
            )

            if not extraction.pages:
                raise ValueError("No readable text could be extracted from this document.")

            _update_job(db, job, "processing", 35, "Splitting document into chunks...")

            chunks = chunk_pages(
                pages=extraction.pages,
                file_type=doc.file_type,
                chunk_size=int(settings.get("chunk_size", 800)),
                chunk_overlap=int(settings.get("chunk_overlap", 120)),
                strategy=str(settings.get("chunking_strategy", "recursive")),
            )

            if not chunks:
                raise ValueError("Document produced zero chunks after splitting.")

            embed_model = str(settings.get("embedding_model", "nomic-embed-text:latest"))
            _update_job(db, job, "processing", 55, f"Generating local embeddings ({embed_model})...")

            texts = [c.content for c in chunks]
            vectors = await embedding_service.embed_documents(texts, model=embed_model)
            if len(vectors) != len(chunks):
                raise RuntimeError(
                    f"Embedding count mismatch: expected {len(chunks)}, got {len(vectors)}"
                )
            vector_size = len(vectors[0])

            _update_job(db, job, "processing", 80, "Storing vectors in local Qdrant...")

            # Remove previous vectors and SQLite chunks if re-indexing
            qdrant_service.delete_document_vectors(doc.id)
            db.query(DocumentChunk).filter(DocumentChunk.document_id == doc.id).delete()
            db.commit()

            qdrant_points = []
            db_chunks = []
            for chunk, vec in zip(chunks, vectors):
                chunk_id = str(uuid.uuid4())
                db_chunks.append(
                    DocumentChunk(
                        id=chunk_id,
                        document_id=doc.id,
                        library_id=doc.library_id,
                        chunk_index=chunk.chunk_index,
                        page_number=chunk.page_number,
                        content=chunk.content,
                        char_count=chunk.char_count,
                        metadata_json={"original_filename": doc.original_filename, "file_type": doc.file_type},
                    )
                )
                qdrant_points.append(
                    {
                        "id": chunk_id,
                        "vector": vec,
                        "payload": {
                            "document_id": doc.id,
                            "library_id": doc.library_id,
                            "original_filename": doc.original_filename,
                            "file_type": doc.file_type,
                            "page_number": chunk.page_number,
                            "chunk_index": chunk.chunk_index,
                            "content": chunk.content,
                        },
                    }
                )

            qdrant_service.upsert_chunks(qdrant_points, vector_size=vector_size)
            db.add_all(db_chunks)

            doc.chunk_count = len(db_chunks)
            doc.page_count = extraction.page_count
            doc.indexing_status = "indexed"
            doc.embedding_model = embed_model
            doc.indexed_at = datetime.now(timezone.utc)
            doc.metadata_json = {
                **(doc.metadata_json or {}),
                **extraction.metadata,
                "ocr_pages": extraction.ocr_pages,
                "embedding_dimension": vector_size,
            }
            db.commit()

            _update_job(db, job, "completed", 100, f"Indexed {len(db_chunks)} chunks.")
            logger.info(f"Document '{doc.original_filename}' ({doc.id}) indexed: {len(db_chunks)} chunks")

        except Exception as exc:
            logger.exception(f"Failed to index document {document_id}: {exc}")
            doc.indexing_status = "failed"
            doc.error_message = str(exc)
            db.commit()
            _update_job(db, job, "failed", 0, str(exc))
