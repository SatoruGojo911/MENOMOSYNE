"""Modular local reranking service for MNEMOSYNE."""

import re
from typing import Any, Dict, List


def _tokenize(text: str) -> List[str]:
    return re.findall(r"[a-z0-9]+", text.lower())


class RerankingService:
    """Memory-efficient local reranker combining lexical overlap, phrase match, and retrieval score.

    Designed as a clean interface so heavier cross-encoder models can be plugged in on higher-RAM hardware.
    """

    def rerank(self, query: str, candidates: List[Dict[str, Any]], top_k: int) -> List[Dict[str, Any]]:
        """Rerank retrieved candidates for precision without loading extra large models."""
        if not candidates:
            return []

        query_tokens = _tokenize(query)
        query_set = set(query_tokens)
        query_lower = query.lower().strip()

        reranked: List[Dict[str, Any]] = []
        for item in candidates:
            content = item.get("content", "")
            content_lower = content.lower()
            content_tokens = _tokenize(content)
            content_set = set(content_tokens)

            # Term coverage
            coverage = len(query_set & content_set) / max(1, len(query_set))

            # Exact phrase or bigram bonus
            phrase_bonus = 0.15 if (len(query_lower) >= 6 and query_lower in content_lower) else 0.0
            bigram_bonus = 0.0
            if len(query_tokens) >= 2:
                bigrams = [f"{query_tokens[i]} {query_tokens[i+1]}" for i in range(len(query_tokens) - 1)]
                hits = sum(1 for bg in bigrams if bg in content_lower)
                bigram_bonus = 0.1 * (hits / len(bigrams))

            base_score = float(item.get("score", 0.0))
            rerank_score = min(1.0, 0.72 * base_score + 0.28 * coverage + phrase_bonus + bigram_bonus)

            updated = dict(item)
            updated["rerank_score"] = round(rerank_score, 4)
            updated["score"] = round(rerank_score, 4)
            reranked.append(updated)

        reranked.sort(key=lambda x: x["score"], reverse=True)
        return reranked[:top_k]


reranking_service = RerankingService()
