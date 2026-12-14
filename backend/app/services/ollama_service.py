"""Local Ollama integration service for MNEMOSYNE."""

import json
from typing import Any, AsyncGenerator, Dict, List, Optional
import httpx

from app.core.config import get_settings
from app.core.logging import logger


RECOMMENDED_MODELS = {
    "chat": [
        {
            "name": "qwen3.5:4b",
            "family": "Qwen 3.5",
            "size_label": "~2.7 GB",
            "ram_required_gb": 5.0,
            "description": "Balanced reasoning and strong instruction following for RAG on Apple Silicon.",
        },
        {
            "name": "llama3.2:latest",
            "family": "Llama 3.2 3B",
            "size_label": "~2.0 GB",
            "ram_required_gb": 4.0,
            "description": "Fast, lightweight 3B model ideal for 8–16 GB Apple Silicon Macs.",
        },
        {
            "name": "gemma3:4b",
            "family": "Gemma 3 4B",
            "size_label": "~3.3 GB",
            "ram_required_gb": 5.5,
            "description": "High-quality 4B model with strong synthesis and summarization.",
        },
        {
            "name": "qwen2.5:latest",
            "family": "Qwen 2.5 7B",
            "size_label": "~4.7 GB",
            "ram_required_gb": 7.5,
            "description": "Higher-capacity 7B model for deeper analysis on 16 GB+ systems.",
        },
    ],
    "embedding": [
        {
            "name": "nomic-embed-text:latest",
            "family": "Nomic Embed Text",
            "size_label": "~274 MB",
            "dimensions": 768,
            "ram_required_gb": 0.6,
            "description": "Fast, accurate 768-d local embeddings with 8192-token context.",
        },
        {
            "name": "mxbai-embed-large:latest",
            "family": "Mixedbread Embed Large",
            "size_label": "~670 MB",
            "dimensions": 1024,
            "ram_required_gb": 1.2,
            "description": "High-precision 1024-d embeddings for dense semantic retrieval.",
        },
    ],
}


class OllamaService:
    """Async client wrapper for local Ollama API."""

    def __init__(self, base_url: Optional[str] = None):
        self.base_url = (base_url or get_settings().OLLAMA_BASE_URL).rstrip("/")

    async def check_health(self) -> Dict[str, Any]:
        """Check if local Ollama server is reachable."""
        try:
            async with httpx.AsyncClient(timeout=5.0) as client:
                resp = await client.get(f"{self.base_url}/api/version")
                if resp.status_code == 200:
                    data = resp.json()
                    return {"connected": True, "version": data.get("version", "unknown"), "url": self.base_url}
                return {"connected": False, "error": f"HTTP {resp.status_code}", "url": self.base_url}
        except Exception as exc:
            return {"connected": False, "error": str(exc), "url": self.base_url}

    async def list_models(self) -> List[Dict[str, Any]]:
        """List locally installed Ollama models."""
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.get(f"{self.base_url}/api/tags")
            resp.raise_for_status()
            data = resp.json()
            models = []
            for m in data.get("models", []):
                details = m.get("details", {})
                name = m.get("name", "")
                is_embed = "embed" in name.lower() or "nomic" in name.lower() or "bge" in name.lower() or "mxbai" in name.lower()
                models.append({
                    "name": name,
                    "size": m.get("size", 0),
                    "modified_at": m.get("modified_at"),
                    "digest": m.get("digest", ""),
                    "family": details.get("family", ""),
                    "parameter_size": details.get("parameter_size", ""),
                    "quantization_level": details.get("quantization_level", ""),
                    "type": "embedding" if is_embed else "chat",
                })
            return models

    async def show_model(self, model_name: str) -> Dict[str, Any]:
        """Retrieve detailed information for an installed model."""
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.post(f"{self.base_url}/api/show", json={"name": model_name})
            resp.raise_for_status()
            data = resp.json()
            return {
                "name": model_name,
                "details": data.get("details", {}),
                "model_info": data.get("model_info", {}),
                "parameters": data.get("parameters", ""),
            }

    async def pull_model_stream(self, model_name: str) -> AsyncGenerator[Dict[str, Any], None]:
        """Stream model download progress from Ollama."""
        async with httpx.AsyncClient(timeout=None) as client:
            async with client.stream(
                "POST",
                f"{self.base_url}/api/pull",
                json={"name": model_name, "stream": True},
            ) as resp:
                resp.raise_for_status()
                async for line in resp.aiter_lines():
                    if not line.strip():
                        continue
                    try:
                        yield json.loads(line)
                    except json.JSONDecodeError:
                        continue

    async def embed_texts(self, texts: List[str], model: str, timeout: float = 120.0) -> List[List[float]]:
        """Generate embeddings for a batch of texts using Ollama /api/embed."""
        if not texts:
            return []
        async with httpx.AsyncClient(timeout=timeout) as client:
            resp = await client.post(
                f"{self.base_url}/api/embed",
                json={"model": model, "input": texts},
            )
            resp.raise_for_status()
            data = resp.json()
            embeddings = data.get("embeddings", [])
            if not embeddings and "embedding" in data:
                embeddings = [data["embedding"]]
            return embeddings

    async def embed_query(self, text: str, model: str, timeout: float = 60.0) -> List[float]:
        """Generate an embedding vector for a single query."""
        vectors = await self.embed_texts([text], model=model, timeout=timeout)
        if not vectors:
            raise RuntimeError(f"Ollama returned empty embedding for model '{model}'")
        return vectors[0]

    async def probe_embedding_dimension(self, model: str) -> int:
        """Probe the embedding vector dimension of a model."""
        vec = await self.embed_query("dimension probe", model=model, timeout=60.0)
        return len(vec)

    async def chat(
        self,
        model: str,
        messages: List[Dict[str, str]],
        temperature: float = 0.2,
        num_ctx: int = 4096,
        max_tokens: int = 1200,
        timeout: float = 120.0,
    ) -> str:
        """Non-streaming chat completion via Ollama."""
        payload = {
            "model": model,
            "messages": messages,
            "stream": False,
            "options": {
                "temperature": temperature,
                "num_ctx": num_ctx,
                "num_predict": max_tokens,
            },
        }
        async with httpx.AsyncClient(timeout=timeout) as client:
            resp = await client.post(f"{self.base_url}/api/chat", json=payload)
            resp.raise_for_status()
            data = resp.json()
            return data.get("message", {}).get("content", "")

    async def stream_chat(
        self,
        model: str,
        messages: List[Dict[str, str]],
        temperature: float = 0.2,
        num_ctx: int = 4096,
        max_tokens: int = 1200,
        timeout: float = 120.0,
    ) -> AsyncGenerator[str, None]:
        """Streaming chat completion via Ollama."""
        payload = {
            "model": model,
            "messages": messages,
            "stream": True,
            "options": {
                "temperature": temperature,
                "num_ctx": num_ctx,
                "num_predict": max_tokens,
            },
        }
        async with httpx.AsyncClient(timeout=timeout) as client:
            async with client.stream("POST", f"{self.base_url}/api/chat", json=payload) as resp:
                resp.raise_for_status()
                async for line in resp.aiter_lines():
                    if not line.strip():
                        continue
                    try:
                        chunk = json.loads(line)
                    except json.JSONDecodeError:
                        continue
                    msg = chunk.get("message", {})
                    token = msg.get("content", "")
                    if token:
                        yield token
                    if chunk.get("done"):
                        break

    async def test_model(self, model: str, prompt: str = "Reply with a brief greeting and confirm you are ready.") -> Dict[str, Any]:
        """Quickly test a local chat or embedding model."""
        is_embed = "embed" in model.lower() or "nomic" in model.lower() or "bge" in model.lower() or "mxbai" in model.lower()
        if is_embed:
            vec = await self.embed_query(prompt, model=model)
            return {"model": model, "type": "embedding", "dimensions": len(vec), "ok": True}
        reply = await self.chat(
            model=model,
            messages=[{"role": "user", "content": prompt}],
            temperature=0.2,
            num_ctx=1024,
            max_tokens=128,
            timeout=60.0,
        )
        return {"model": model, "type": "chat", "response": reply, "ok": True}


ollama_service = OllamaService()
