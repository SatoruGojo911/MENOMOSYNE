"""RAG response generation, evidence evaluation, and citation service."""

from datetime import datetime, timezone
from typing import Any, AsyncGenerator, Dict, List, Optional
from sqlalchemy.orm import Session

from app.core.logging import logger
from app.core.settings_manager import get_all_settings
from app.db.models import Conversation, Document, Message
from app.services.ollama_service import ollama_service
from app.services.retrieval_service import retrieval_service


SYSTEM_PROMPT = """You are MNEMOSYNE, a private, local-first personal knowledge assistant inspired by the Greek Titaness of memory.

Your primary duty is maximum factual accuracy and strict citation integrity.

Rules:
1. Base your answer primarily on the numbered Archive Excerpts provided below.
2. Cite sources inline using bracketed numbers like [1], [2] immediately after claims supported by those excerpts.
3. Never invent citations, filenames, page numbers, or facts not present in the excerpts.
4. Clearly distinguish between information from the user's Archive Excerpts and any brief general knowledge (explicitly label general knowledge if used).
5. If the Archive Excerpts do not contain enough evidence to answer the question, acknowledge the gap clearly and explain what was or was not found.
6. Format responses cleanly in Markdown with clear structure."""


def assemble_context(
    chunks: List[Dict[str, Any]],
    max_chars: int = 12000,
    strategy: str = "relevance",
) -> tuple[str, List[Dict[str, Any]]]:
    """Assemble numbered context blocks and matching citation metadata."""
    if not chunks:
        return "", []

    ordered = list(chunks)
    if strategy == "document_order":
        ordered.sort(key=lambda c: (c.get("original_filename", ""), c.get("page_number") or 0, c.get("chunk_index") or 0))
    elif strategy == "diverse":
        # Interleave chunks across different documents
        by_doc: Dict[str, List[Dict[str, Any]]] = {}
        for c in ordered:
            by_doc.setdefault(c["document_id"], []).append(c)
        interleaved: List[Dict[str, Any]] = []
        while any(by_doc.values()):
            for doc_id in list(by_doc.keys()):
                if by_doc[doc_id]:
                    interleaved.append(by_doc[doc_id].pop(0))
                else:
                    del by_doc[doc_id]
        ordered = interleaved

    blocks: List[str] = []
    citations: List[Dict[str, Any]] = []
    total_chars = 0

    for idx, chunk in enumerate(ordered, start=1):
        page_label = f"Page {chunk['page_number']}" if chunk.get("page_number") else "Section"
        header = f"[{idx}] Source: {chunk.get('original_filename', 'Unknown')} ({page_label}, Relevance: {chunk.get('score', 0):.2f})"
        block = f"{header}\n{chunk['content']}"

        if total_chars + len(block) > max_chars and blocks:
            break

        blocks.append(block)
        total_chars += len(block)
        citations.append({
            "index": idx,
            "chunk_id": chunk["chunk_id"],
            "document_id": chunk["document_id"],
            "library_id": chunk.get("library_id"),
            "filename": chunk.get("original_filename", "Unknown"),
            "file_type": chunk.get("file_type", ""),
            "page_number": chunk.get("page_number"),
            "chunk_index": chunk.get("chunk_index"),
            "score": chunk.get("score", 0.0),
            "excerpt": chunk["content"][:400] + ("..." if len(chunk["content"]) > 400 else ""),
            "full_content": chunk["content"],
        })

    return "\n\n---\n\n".join(blocks), citations


def _build_messages(
    query: str,
    context_text: str,
    evidence_sufficient: bool,
    history: List[Message],
) -> List[Dict[str, str]]:
    messages: List[Dict[str, str]] = [{"role": "system", "content": SYSTEM_PROMPT}]

    # Include recent conversation turns (excluding old retrieved blocks)
    for msg in history[-6:]:
        messages.append({"role": msg.role, "content": msg.content[:1500]})

    if evidence_sufficient and context_text:
        user_prompt = (
            f"Archive Excerpts:\n\n{context_text}\n\n"
            f"---\n\nUser Question: {query}\n\n"
            "Answer accurately using the Archive Excerpts above and cite sources as [1], [2], etc."
        )
    else:
        user_prompt = (
            f"Archive Excerpts:\n{context_text if context_text else '(No sufficiently relevant excerpts were found in the selected libraries.)'}\n\n"
            f"---\n\nUser Question: {query}\n\n"
            "Note: Retrieved archive evidence is below the confidence threshold. "
            "Explicitly inform the user that the selected archive libraries do not contain sufficient evidence to answer definitively, "
            "mention any partial clues if present, and do not invent citations."
        )

    messages.append({"role": "user", "content": user_prompt})
    return messages


def _touch_accessed_documents(db: Session, citations: List[Dict[str, Any]]) -> None:
    doc_ids = {c["document_id"] for c in citations if c.get("document_id")}
    if not doc_ids:
        return
    now = datetime.now(timezone.utc)
    db.query(Document).filter(Document.id.in_(list(doc_ids))).update(
        {"last_accessed_at": now}, synchronize_session=False
    )
    db.commit()


def _build_follow_ups(query: str, citations: List[Dict[str, Any]]) -> List[str]:
    if not citations:
        return [
            "Which libraries should I upload or search for this topic?",
            "Can you search with broader keywords across all libraries?",
        ]
    top_doc = citations[0]["filename"]
    return [
        f"What else does {top_doc} say about this topic?",
        "Can you summarize the key points with exact page citations?",
        "Are there any contradictions or gaps across the retrieved sources?",
    ]


class RagService:
    """Orchestrates retrieval, evidence checking, and Ollama response generation."""

    async def prepare_context(
        self,
        db: Session,
        conversation: Conversation,
        query: str,
        library_ids: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        settings = get_all_settings(db)
        effective_libs = library_ids if library_ids is not None else (conversation.library_ids or None)
        if effective_libs is not None and len(effective_libs) == 0:
            effective_libs = None

        candidates = await retrieval_service.retrieve(
            db=db,
            query=query,
            mode="hybrid" if settings.get("hybrid_search", True) else "dense",
            library_ids=effective_libs,
        )

        evidence_threshold = float(settings.get("evidence_threshold", 0.28))
        top_score = max((c.get("score", 0.0) for c in candidates), default=0.0)
        evidence_sufficient = bool(candidates) and top_score >= evidence_threshold

        context_text, citations = assemble_context(
            chunks=candidates,
            max_chars=int(settings.get("max_context_chars", 12000)),
            strategy=str(settings.get("context_assembly_strategy", "relevance")),
        )

        history = (
            db.query(Message)
            .filter(Message.conversation_id == conversation.id)
            .order_by(Message.created_at.asc())
            .all()
        )

        messages = _build_messages(
            query=query,
            context_text=context_text,
            evidence_sufficient=evidence_sufficient,
            history=history,
        )

        return {
            "settings": settings,
            "citations": citations,
            "evidence_sufficient": evidence_sufficient,
            "messages": messages,
        }

    async def generate_answer(
        self,
        db: Session,
        conversation: Conversation,
        query: str,
        library_ids: Optional[List[str]] = None,
    ) -> Message:
        """Non-streaming RAG response generation."""
        user_msg = Message(
            conversation_id=conversation.id,
            role="user",
            content=query,
        )
        db.add(user_msg)
        db.commit()

        prep = await self.prepare_context(db, conversation, query, library_ids)
        settings = prep["settings"]
        chat_model = str(settings.get("chat_model", "llama3.2:latest"))

        answer_text = await ollama_service.chat(
            model=chat_model,
            messages=prep["messages"],
            temperature=float(settings.get("temperature", 0.2)),
            num_ctx=int(settings.get("context_length", 4096)),
            max_tokens=int(settings.get("max_tokens", 1200)),
            timeout=float(settings.get("timeout_seconds", 120)),
        )

        follow_ups = _build_follow_ups(query, prep["citations"])
        assistant_msg = Message(
            conversation_id=conversation.id,
            role="assistant",
            content=answer_text,
            citations=prep["citations"],
            follow_ups=follow_ups,
            model_used=chat_model,
            evidence_sufficient=1 if prep["evidence_sufficient"] else 0,
        )
        db.add(assistant_msg)
        if conversation.title == "New Conversation":
            conversation.title = query[:60].strip() + ("..." if len(query) > 60 else "")
        conversation.updated_at = datetime.now(timezone.utc)
        db.commit()
        db.refresh(assistant_msg)
        _touch_accessed_documents(db, prep["citations"])
        return assistant_msg

    async def stream_answer(
        self,
        db: Session,
        conversation: Conversation,
        query: str,
        library_ids: Optional[List[str]] = None,
        save_user_message: bool = True,
    ) -> AsyncGenerator[Dict[str, Any], None]:
        """Streaming RAG response generator yielding structured SSE event dicts."""
        if save_user_message:
            user_msg = Message(
                conversation_id=conversation.id,
                role="user",
                content=query,
            )
            db.add(user_msg)
            if conversation.title == "New Conversation":
                conversation.title = query[:60].strip() + ("..." if len(query) > 60 else "")
            conversation.updated_at = datetime.now(timezone.utc)
            db.commit()

        try:
            prep = await self.prepare_context(db, conversation, query, library_ids)
            settings = prep["settings"]
            chat_model = str(settings.get("chat_model", "llama3.2:latest"))
            citations = prep["citations"]
            evidence_sufficient = prep["evidence_sufficient"]

            yield {
                "event": "citations",
                "data": {
                    "citations": citations,
                    "evidence_sufficient": evidence_sufficient,
                    "model": chat_model,
                },
            }

            full_text_parts: List[str] = []
            async for token in ollama_service.stream_chat(
                model=chat_model,
                messages=prep["messages"],
                temperature=float(settings.get("temperature", 0.2)),
                num_ctx=int(settings.get("context_length", 4096)),
                max_tokens=int(settings.get("max_tokens", 1200)),
                timeout=float(settings.get("timeout_seconds", 120)),
            ):
                full_text_parts.append(token)
                yield {"event": "token", "data": {"token": token}}

            full_text = "".join(full_text_parts)
            follow_ups = _build_follow_ups(query, citations)

            assistant_msg = Message(
                conversation_id=conversation.id,
                role="assistant",
                content=full_text,
                citations=citations,
                follow_ups=follow_ups,
                model_used=chat_model,
                evidence_sufficient=1 if evidence_sufficient else 0,
            )
            db.add(assistant_msg)
            conversation.updated_at = datetime.now(timezone.utc)
            db.commit()
            db.refresh(assistant_msg)
            _touch_accessed_documents(db, citations)

            yield {
                "event": "done",
                "data": {
                    "message_id": assistant_msg.id,
                    "conversation_id": conversation.id,
                    "conversation_title": conversation.title,
                    "follow_ups": follow_ups,
                    "model_used": chat_model,
                    "evidence_sufficient": evidence_sufficient,
                },
            }
        except Exception as exc:
            logger.exception(f"Streaming RAG error: {exc}")
            yield {"event": "error", "data": {"error": str(exc)}}


rag_service = RagService()
