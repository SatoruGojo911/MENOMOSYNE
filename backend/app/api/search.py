"""Semantic, keyword, and hybrid search endpoints."""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.db.database import get_db
from app.schemas.api import SearchRequest
from app.services.retrieval_service import retrieval_service

router = APIRouter(prefix="/search", tags=["Search"])


@router.post("")
async def search_archive(payload: SearchRequest, db: Session = Depends(get_db)):
    """Execute dense, keyword, or hybrid search with library, document, and metadata filters."""
    try:
        results = await retrieval_service.retrieve(
            db=db,
            query=payload.query,
            mode=payload.mode,
            top_k=payload.top_k,
            similarity_threshold=payload.similarity_threshold,
            dense_weight=payload.dense_weight,
            reranking_enabled=payload.reranking_enabled,
            library_ids=payload.library_ids or None,
            document_ids=payload.document_ids or None,
            file_types=payload.file_types or None,
        )
        return {
            "query": payload.query,
            "mode": payload.mode,
            "count": len(results),
            "results": results,
        }
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Search failed: {exc}")
