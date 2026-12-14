"""Local embedding generation service using Ollama."""

from typing import List
from app.services.ollama_service import ollama_service
from app.core.logging import logger


class EmbeddingService:
    """Generates local embeddings via Ollama in memory-conscious batches."""

    BATCH_SIZE = 16

    async def embed_documents(self, texts: List[str], model: str) -> List[List[float]]:
        """Embed a list of document chunks in batches."""
        if not texts:
            return []
        all_vectors: List[List[float]] = []
        for i in range(0, len(texts), self.BATCH_SIZE):
            batch = texts[i : i + self.BATCH_SIZE]
            try:
                vectors = await ollama_service.embed_texts(batch, model=model, timeout=120.0)
                all_vectors.extend(vectors)
            except Exception as exc:
                logger.error(f"Embedding batch {i}-{i+len(batch)} failed for model '{model}': {exc}")
                raise
        return all_vectors

    async def embed_query(self, query: str, model: str) -> List[float]:
        """Embed a single search/chat query."""
        return await ollama_service.embed_query(query, model=model, timeout=60.0)

    async def get_dimension(self, model: str) -> int:
        """Probe the vector dimension for the specified embedding model."""
        return await ollama_service.probe_embedding_dimension(model)


embedding_service = EmbeddingService()
