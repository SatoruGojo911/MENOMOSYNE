"""Local persistent Qdrant vector store service for MNEMOSYNE."""

from typing import Any, Dict, List, Optional
from qdrant_client import QdrantClient
from qdrant_client.models import (
    Distance,
    FieldCondition,
    Filter,
    MatchAny,
    MatchValue,
    PointStruct,
    VectorParams,
    PayloadSchemaType,
)

from app.core.config import get_settings
from app.core.logging import logger


COLLECTION_NAME = "mnemosyne_chunks"


class QdrantService:
    """Manages local persistent Qdrant vector storage and retrieval."""

    def __init__(self, path: Optional[str] = None):
        settings = get_settings()
        self.path = path or str(settings.qdrant_path)
        self._client: Optional[QdrantClient] = None

    @property
    def client(self) -> QdrantClient:
        if self._client is None:
            self._client = QdrantClient(path=self.path)
        return self._client

    def close(self) -> None:
        if self._client is not None:
            self._client.close()
            self._client = None

    def ensure_collection(self, vector_size: int) -> None:
        """Ensure the collection exists with the expected vector dimension."""
        collections = [c.name for c in self.client.get_collections().collections]
        if COLLECTION_NAME not in collections:
            self.client.create_collection(
                collection_name=COLLECTION_NAME,
                vectors_config=VectorParams(size=vector_size, distance=Distance.COSINE),
            )
            logger.info(f"Created Qdrant collection '{COLLECTION_NAME}' with dim={vector_size}")
            return

        info = self.client.get_collection(COLLECTION_NAME)
        existing_size = info.config.params.vectors.size
        if existing_size != vector_size:
            raise ValueError(
                f"Embedding dimension mismatch: Qdrant collection has dim={existing_size}, "
                f"but active embedding model produces dim={vector_size}. "
                "Run a controlled re-index to rebuild the collection."
            )

    def recreate_collection(self, vector_size: int) -> None:
        """Drop and recreate the collection for a new embedding dimension."""
        collections = [c.name for c in self.client.get_collections().collections]
        if COLLECTION_NAME in collections:
            self.client.delete_collection(COLLECTION_NAME)
        self.client.create_collection(
            collection_name=COLLECTION_NAME,
            vectors_config=VectorParams(size=vector_size, distance=Distance.COSINE),
        )
        logger.info(f"Recreated Qdrant collection '{COLLECTION_NAME}' with dim={vector_size}")

    def upsert_chunks(self, points: List[Dict[str, Any]], vector_size: int) -> None:
        """Upsert chunk vectors and metadata payloads into Qdrant."""
        if not points:
            return
        self.ensure_collection(vector_size)
        structs = [
            PointStruct(
                id=p["id"],
                vector=p["vector"],
                payload=p["payload"],
            )
            for p in points
        ]
        self.client.upsert(collection_name=COLLECTION_NAME, points=structs, wait=True)

    def delete_document_vectors(self, document_id: str) -> None:
        """Delete all vectors belonging to a document."""
        collections = [c.name for c in self.client.get_collections().collections]
        if COLLECTION_NAME not in collections:
            return
        self.client.delete(
            collection_name=COLLECTION_NAME,
            points_selector=Filter(
                must=[FieldCondition(key="document_id", match=MatchValue(value=document_id))]
            ),
            wait=True,
        )

    def update_document_library(self, document_id: str, library_id: str) -> None:
        """Update library_id payload for all chunks of a document."""
        collections = [c.name for c in self.client.get_collections().collections]
        if COLLECTION_NAME not in collections:
            return
        self.client.set_payload(
            collection_name=COLLECTION_NAME,
            payload={"library_id": library_id},
            points=Filter(
                must=[FieldCondition(key="document_id", match=MatchValue(value=document_id))]
            ),
            wait=True,
        )

    def search(
        self,
        query_vector: List[float],
        top_k: int = 6,
        library_ids: Optional[List[str]] = None,
        document_ids: Optional[List[str]] = None,
        file_types: Optional[List[str]] = None,
        score_threshold: Optional[float] = None,
    ) -> List[Dict[str, Any]]:
        """Perform dense vector search with optional metadata filters."""
        collections = [c.name for c in self.client.get_collections().collections]
        if COLLECTION_NAME not in collections:
            return []

        must_conditions = []
        if library_ids:
            must_conditions.append(
                FieldCondition(key="library_id", match=MatchAny(any=library_ids))
            )
        if document_ids:
            must_conditions.append(
                FieldCondition(key="document_id", match=MatchAny(any=document_ids))
            )
        if file_types:
            must_conditions.append(
                FieldCondition(key="file_type", match=MatchAny(any=file_types))
            )

        query_filter = Filter(must=must_conditions) if must_conditions else None

        response = self.client.query_points(
            collection_name=COLLECTION_NAME,
            query=query_vector,
            query_filter=query_filter,
            limit=top_k,
            score_threshold=score_threshold,
            with_payload=True,
        )

        results = []
        for point in response.points:
            payload = point.payload or {}
            results.append({
                "chunk_id": str(point.id),
                "score": float(point.score),
                "document_id": payload.get("document_id"),
                "library_id": payload.get("library_id"),
                "original_filename": payload.get("original_filename"),
                "file_type": payload.get("file_type"),
                "page_number": payload.get("page_number"),
                "chunk_index": payload.get("chunk_index"),
                "content": payload.get("content", ""),
            })
        return results

    def get_health(self) -> Dict[str, Any]:
        """Return Qdrant local storage health and collection stats."""
        try:
            collections = [c.name for c in self.client.get_collections().collections]
            if COLLECTION_NAME not in collections:
                return {
                    "healthy": True,
                    "collection": COLLECTION_NAME,
                    "initialized": False,
                    "points_count": 0,
                    "vector_size": None,
                    "path": self.path,
                }
            info = self.client.get_collection(COLLECTION_NAME)
            return {
                "healthy": True,
                "collection": COLLECTION_NAME,
                "initialized": True,
                "points_count": info.points_count or 0,
                "vector_size": info.config.params.vectors.size,
                "path": self.path,
            }
        except Exception as exc:
            return {
                "healthy": False,
                "error": str(exc),
                "path": self.path,
            }


qdrant_service = QdrantService()
