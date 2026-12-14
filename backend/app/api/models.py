"""Ollama model management endpoints for Model Studio."""

import json
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from sse_starlette.sse import EventSourceResponse

from app.core.settings_manager import get_all_settings, update_settings
from app.db.database import get_db
from app.schemas.api import ModelPullRequest, ModelSelectRequest, ModelTestRequest
from app.services.embedding_service import embedding_service
from app.services.ollama_service import RECOMMENDED_MODELS, ollama_service
from app.services.qdrant_service import qdrant_service

router = APIRouter(prefix="/models", tags=["Models"])


@router.get("")
async def list_models(db: Session = Depends(get_db)):
    """List locally installed Ollama models, active selections, and recommended models."""
    health = await ollama_service.check_health()
    settings = get_all_settings(db)
    installed = []
    if health.get("connected"):
        try:
            installed = await ollama_service.list_models()
        except Exception as exc:
            health = {"connected": False, "error": str(exc), "url": health.get("url")}

    return {
        "ollama": health,
        "installed": installed,
        "recommended": RECOMMENDED_MODELS,
        "active": {
            "chat_model": settings.get("chat_model"),
            "embedding_model": settings.get("embedding_model"),
            "embedding_dimension": settings.get("embedding_dimension"),
        },
    }


@router.get("/{model_name:path}")
async def get_model_details(model_name: str):
    """Retrieve model details from Ollama."""
    try:
        return await ollama_service.show_model(model_name)
    except Exception as exc:
        raise HTTPException(status_code=404, detail=f"Model '{model_name}' not found or Ollama unreachable: {exc}")


@router.post("/select")
async def select_models(payload: ModelSelectRequest, db: Session = Depends(get_db)):
    """Select active chat and/or embedding model. Detects dimension changes."""
    current = get_all_settings(db)
    updates = {}
    requires_reindex = False
    new_dimension = current.get("embedding_dimension")

    if payload.chat_model:
        updates["chat_model"] = payload.chat_model

    if payload.embedding_model and payload.embedding_model != current.get("embedding_model"):
        try:
            new_dimension = await embedding_service.get_dimension(payload.embedding_model)
        except Exception as exc:
            raise HTTPException(
                status_code=400,
                detail=f"Could not probe embedding model '{payload.embedding_model}': {exc}",
            )
        updates["embedding_model"] = payload.embedding_model
        updates["embedding_dimension"] = new_dimension

        q_health = qdrant_service.get_health()
        if q_health.get("initialized") and q_health.get("points_count", 0) > 0:
            requires_reindex = True

    updated = update_settings(db, updates)
    return {
        "active": {
            "chat_model": updated.get("chat_model"),
            "embedding_model": updated.get("embedding_model"),
            "embedding_dimension": new_dimension,
        },
        "requires_reindex": requires_reindex,
    }


@router.post("/pull")
async def pull_model(payload: ModelPullRequest):
    """Stream model download progress from Ollama via SSE."""
    async def event_generator():
        try:
            async for status in ollama_service.pull_model_stream(payload.name):
                yield {"event": "progress", "data": json.dumps(status)}
            yield {"event": "done", "data": json.dumps({"name": payload.name, "status": "success"})}
        except Exception as exc:
            yield {"event": "error", "data": json.dumps({"error": str(exc)})}

    return EventSourceResponse(event_generator())


@router.post("/test")
async def test_model(payload: ModelTestRequest):
    """Test a local chat or embedding model."""
    try:
        return await ollama_service.test_model(payload.name, payload.prompt)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Model test failed: {exc}")
