"""Conversational RAG and conversation history endpoints."""

import json
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from sse_starlette.sse import EventSourceResponse

from app.db.database import get_db, get_db_context
from app.db.models import Conversation, Message
from app.schemas.api import ChatRequest, ConversationCreate, ConversationUpdate
from app.services.rag_service import rag_service

router = APIRouter(tags=["Chat & Conversations"])


def _conv_to_dict(c: Conversation, include_messages: bool = False) -> dict:
    data = {
        "id": c.id,
        "title": c.title,
        "library_ids": c.library_ids or [],
        "created_at": c.created_at.isoformat(),
        "updated_at": c.updated_at.isoformat(),
    }
    if include_messages:
        data["messages"] = [
            {
                "id": m.id,
                "role": m.role,
                "content": m.content,
                "citations": m.citations or [],
                "follow_ups": m.follow_ups or [],
                "model_used": m.model_used,
                "evidence_sufficient": bool(m.evidence_sufficient),
                "created_at": m.created_at.isoformat(),
            }
            for m in c.messages
        ]
    return data


@router.get("/conversations")
def list_conversations(db: Session = Depends(get_db)):
    """List all conversations ordered by most recently updated."""
    convs = db.query(Conversation).order_by(Conversation.updated_at.desc()).all()
    return {"conversations": [_conv_to_dict(c) for c in convs]}


@router.post("/conversations", status_code=201)
def create_conversation(payload: ConversationCreate, db: Session = Depends(get_db)):
    """Create a new conversation with optional library scope."""
    conv = Conversation(title=payload.title.strip(), library_ids=payload.library_ids)
    db.add(conv)
    db.commit()
    db.refresh(conv)
    return _conv_to_dict(conv, include_messages=True)


@router.get("/conversations/{conversation_id}")
def get_conversation(conversation_id: str, db: Session = Depends(get_db)):
    """Fetch a conversation and all its messages."""
    conv = db.query(Conversation).filter(Conversation.id == conversation_id).first()
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found")
    return _conv_to_dict(conv, include_messages=True)


@router.put("/conversations/{conversation_id}")
def update_conversation(
    conversation_id: str,
    payload: ConversationUpdate,
    db: Session = Depends(get_db),
):
    """Rename a conversation or update its selected library IDs."""
    conv = db.query(Conversation).filter(Conversation.id == conversation_id).first()
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found")
    if payload.title is not None:
        conv.title = payload.title.strip()
    if payload.library_ids is not None:
        conv.library_ids = payload.library_ids
    db.commit()
    db.refresh(conv)
    return _conv_to_dict(conv)


@router.delete("/conversations/{conversation_id}")
def delete_conversation(conversation_id: str, db: Session = Depends(get_db)):
    """Delete a conversation and its messages."""
    conv = db.query(Conversation).filter(Conversation.id == conversation_id).first()
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found")
    db.delete(conv)
    db.commit()
    return {"deleted": True, "id": conversation_id}


def _get_or_create_conversation(
    db: Session,
    conversation_id: Optional[str],
    library_ids: Optional[list[str]],
) -> Conversation:
    if conversation_id:
        conv = db.query(Conversation).filter(Conversation.id == conversation_id).first()
        if not conv:
            raise HTTPException(status_code=404, detail="Conversation not found")
        if library_ids is not None:
            conv.library_ids = library_ids
            db.commit()
        return conv

    conv = Conversation(
        title="New Conversation",
        library_ids=library_ids or [],
    )
    db.add(conv)
    db.commit()
    db.refresh(conv)
    return conv


@router.post("/chat")
async def chat_non_streaming(payload: ChatRequest, db: Session = Depends(get_db)):
    """Non-streaming RAG chat endpoint."""
    conv = _get_or_create_conversation(db, payload.conversation_id, payload.library_ids)
    msg = await rag_service.generate_answer(
        db=db,
        conversation=conv,
        query=payload.message,
        library_ids=payload.library_ids,
    )
    return {
        "conversation_id": conv.id,
        "conversation_title": conv.title,
        "message": {
            "id": msg.id,
            "role": msg.role,
            "content": msg.content,
            "citations": msg.citations or [],
            "follow_ups": msg.follow_ups or [],
            "model_used": msg.model_used,
            "evidence_sufficient": bool(msg.evidence_sufficient),
            "created_at": msg.created_at.isoformat(),
        },
    }


@router.post("/chat/stream")
async def chat_streaming(payload: ChatRequest, db: Session = Depends(get_db)):
    """Streaming RAG chat endpoint using Server-Sent Events (SSE)."""
    conv = _get_or_create_conversation(db, payload.conversation_id, payload.library_ids)
    conv_id = conv.id

    if payload.regenerate:
        # Remove the last assistant message if regenerating
        last_msg = (
            db.query(Message)
            .filter(Message.conversation_id == conv_id)
            .order_by(Message.created_at.desc())
            .first()
        )
        if last_msg and last_msg.role == "assistant":
            db.delete(last_msg)
            db.commit()

    async def event_generator():
        with get_db_context() as stream_db:
            stream_conv = stream_db.query(Conversation).filter(Conversation.id == conv_id).first()
            if not stream_conv:
                yield {"event": "error", "data": json.dumps({"error": "Conversation not found"})}
                return

            yield {
                "event": "meta",
                "data": json.dumps({"conversation_id": stream_conv.id}),
            }

            async for evt in rag_service.stream_answer(
                db=stream_db,
                conversation=stream_conv,
                query=payload.message,
                library_ids=payload.library_ids,
                save_user_message=not payload.regenerate,
            ):
                yield {"event": evt["event"], "data": json.dumps(evt["data"])}

    return EventSourceResponse(event_generator())
