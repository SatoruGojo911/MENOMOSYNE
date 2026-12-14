"""Hybrid retrieval service combining Qdrant dense vectors and BM25 keyword search."""

import re
from typing import Any, Dict, List, Optional
from rank_bm25 import BM25Okapi
from sqlalchemy.orm import Session

from app.core.settings_manager import get_all_settings
from app.db.models import Document, DocumentChunk
from app.services.embedding_service import embedding_service
from app.services.qdrant_service import qdrant_service
from app.services.reranking_service import reranking_service


def preprocess_query(query: str) -> str:
    """Normalize whitespace in user query."""
    return re.sub(r"\s+", " ", query).strip()


def _tokenize(text: str) -> List[str]:
    return re.findall(r"[a-z0-9]+", text.lower())


class RetrievalService:
    """Executes dense, keyword, and hybrid retrieval with metadata filtering."""

    def keyword_search(
        self,
        db: Session,
        query: str,
        top_k: int = 6,
        library_ids: Optional[List[str]] = None,
        document_ids: Optional[List[str]] = None,
        file_types: Optional[List[str]] = None,
    ) -> List[Dict[str, Any]]:
        """Perform BM25 keyword search over indexed SQLite chunks."""
        q = db.query(DocumentChunk, Document).join(
            Document, DocumentChunk.document_id == Document.id
        ).filter(Document.indexing_status == "indexed")

        if library_ids:
            q = q.filter(DocumentChunk.library_id.in_(library_ids))
        if document_ids:
            q = q.filter(DocumentChunk.document_id.in_(document_ids))
        if file_types:
            q = q.filter(Document.file_type.in_(file_types))

        rows = q.all()
        if not rows:
            return []

        query_tokens = _tokenize(query)
        if not query_tokens:
            return []

        corpus = [_tokenize(chunk.content) for chunk, _ in rows]
        bm25 = BM25Okapi(corpus)
        raw_scores = bm25.get_scores(query_tokens)

        max_score = float(max(raw_scores)) if len(raw_scores) > 0 else 0.0
        if max_score <= 0:
            return []

        scored: List[Dict[str, Any]] = []
        for (chunk, doc), raw in zip(rows, raw_scores):
            if raw <= 0:
                continue
            norm_score = float(raw) / max_score
            scored.append({
                "chunk_id": chunk.id,
                "score": round(norm_score, 4),
                "keyword_score": round(norm_score, 4),
                "dense_score": 0.0,
                "document_id": doc.id,
                "library_id": doc.library_id,
                "original_filename": doc.original_filename,
                "file_type": doc.file_type,
                "page_number": chunk.page_number,
                "chunk_index": chunk.chunk_index,
                "content": chunk.content,
            })

        scored.sort(key=lambda x: x["score"], reverse=True)
        return scored[:top_k]

    async def retrieve(
        self,
        db: Session,
        query: str,
        mode: str = "hybrid",  # dense | keyword | hybrid
        top_k: Optional[int] = None,
        similarity_threshold: Optional[float] = None,
        dense_weight: Optional[float] = None,
        reranking_enabled: Optional[bool] = None,
        library_ids: Optional[List[str]] = None,
        document_ids: Optional[List[str]] = None,
        file_types: Optional[List[str]] = None,
    ) -> List[Dict[str, Any]]:
        """Retrieve relevant chunks using dense, keyword, or hybrid search."""
        cleaned_query = preprocess_query(query)
        if not cleaned_query:
            return []

        settings = get_all_settings(db)
        k = top_k if top_k is not None else int(settings.get("retrieval_top_k", 6))
        threshold = similarity_threshold if similarity_threshold is not None else float(settings.get("similarity_threshold", 0.25))
        d_weight = dense_weight if dense_weight is not None else float(settings.get("dense_weight", 0.65))
        use_rerank = reranking_enabled if reranking_enabled is not None else bool(settings.get("reranking_enabled", True))

        if mode == "hybrid" and not bool(settings.get("hybrid_search", True)):
            mode = "dense"

        fetch_k = max(k * 2, 12) if use_rerank or mode == "hybrid" else k

        dense_results: List[Dict[str, Any]] = []
        keyword_results: List[Dict[str, Any]] = []

        if mode in ("dense", "hybrid"):
            embed_model = str(settings.get("embedding_model", "nomic-embed-text:latest"))
            query_vec = await embedding_service.embed_query(cleaned_query, model=embed_model)
            dense_results = qdrant_service.search(
                query_vector=query_vec,
                top_k=fetch_k,
                library_ids=library_ids,
                document_ids=document_ids,
                file_types=file_types,
                score_threshold=threshold if mode == "dense" else max(0.0, threshold * 0.6),
            )
            for item in dense_results:
                item["dense_score"] = round(float(item["score"]), 4)
                item["keyword_score"] = 0.0

        if mode in ("keyword", "hybrid"):
            keyword_results = self.keyword_search(
                db=db,
                query=cleaned_query,
                top_k=fetch_k,
                library_ids=library_ids,
                document_ids=document_ids,
                file_types=file_types,
            )

        if mode == "dense":
            candidates = dense_results
        elif mode == "keyword":
            candidates = keyword_results
        else:
            # Hybrid fusion: weighted score combination + RRF boost
            merged: Dict[str, Dict[str, Any]] = {}
            k_weight = max(0.0, 1.0 - d_weight)

            for rank, item in enumerate(dense_results):
                cid = item["chunk_id"]
                rrf = 1.0 / (60 + rank + 1)
                entry = dict(item)
                entry["_rrf"] = d_weight * rrf
                entry["score"] = d_weight * item["dense_score"]
                merged[cid] = entry

            for rank, item in enumerate(keyword_results):
                cid = item["chunk_id"]
                rrf = 1.0 / (60 + rank + 1)
                if cid in merged:
                    merged[cid]["keyword_score"] = item["keyword_score"]
                    merged[cid]["_rrf"] += k_weight * rrf
                    merged[cid]["score"] += k_weight * item["keyword_score"]
                else:
                    entry = dict(item)
                    entry["_rrf"] = k_weight * rrf
                    entry["score"] = k_weight * item["keyword_score"]
                    merged[cid] = entry

            candidates = list(merged.values())
            for item in candidates:
                item["score"] = round(min(1.0, item["score"] + item.pop("_rrf", 0.0) * 5.0), 4)
            candidates.sort(key=lambda x: x["score"], reverse=True)
            candidates = [c for c in candidates if c["score"] >= threshold * 0.8]

        if use_rerank and candidates:
            return reranking_service.rerank(cleaned_query, candidates, top_k=k)

        return candidates[:k]


retrieval_service = RetrievalService()
