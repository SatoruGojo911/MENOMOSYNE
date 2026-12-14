"""FastAPI application entry point for MNEMOSYNE."""

from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core.config import get_settings
from app.core.logging import logger
from app.core.settings_manager import ensure_default_library
from app.db.database import get_db_context, init_db
from app.services.ollama_service import ollama_service
from app.services.qdrant_service import qdrant_service

from app.api import chat, documents, health, libraries, models, search, settings as settings_router


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Startup & shutdown lifecycle checks."""
    cfg = get_settings()
    cfg.ensure_directories()
    init_db()
    with get_db_context() as db:
        ensure_default_library(db)

    q_health = qdrant_service.get_health()
    o_health = await ollama_service.check_health()
    logger.info(f"MNEMOSYNE started | Qdrant healthy={q_health.get('healthy')} | Ollama connected={o_health.get('connected')}")
    yield
    qdrant_service.close()
    logger.info("MNEMOSYNE shutdown complete")


app_cfg = get_settings()

app = FastAPI(
    title="MNEMOSYNE API",
    description="Your Personal Knowledge Archive — Local-First Privacy RAG Engine",
    version=app_cfg.APP_VERSION,
    lifespan=lifespan,
)

# Restrict CORS to localhost origins only
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:4173",
        "http://127.0.0.1:4173",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(health.router, prefix="/api")
app.include_router(models.router, prefix="/api")
app.include_router(libraries.router, prefix="/api")
app.include_router(documents.router, prefix="/api")
app.include_router(chat.router, prefix="/api")
app.include_router(search.router, prefix="/api")
app.include_router(settings_router.router, prefix="/api")
