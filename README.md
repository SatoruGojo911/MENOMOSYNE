# MNEMOSYNE — Your Personal Knowledge Archive

**Tagline:** *Your Knowledge. Your Memory. Your AI.*

MNEMOSYNE is a locally hosted, privacy-first Retrieval-Augmented Generation (RAG) application built for macOS (Apple Silicon) and optimized for 8–16 GB RAM environments. All document storage, vector indexing, embeddings, and LLM inference run 100% locally.

---

## Architecture & Tech Stack

- **Backend:** Python 3.11+, FastAPI, LangChain, Pydantic, SQLAlchemy, SQLite (WAL mode)
- **Vector Store:** Qdrant in local persistent-storage mode (`backend/data/qdrant`)
- **Local AI:** Ollama (`http://127.0.0.1:11434`) for chat and embedding models
- **OCR:** macOS native Vision OCR (`ocrmac`) with `pytesseract` fallback
- **Frontend:** React, TypeScript, Vite, Tailwind CSS, TanStack Query, Lucide icons

---

## Quick Start (macOS)

### 1. Prerequisites
- Python 3.11+
- Node.js 20+
- [Ollama](https://ollama.com) installed locally

### 2. Install Recommended Local Models
```bash
ollama serve &
ollama pull llama3.2
ollama pull nomic-embed-text
```
Other recommended chat models for 16 GB Apple Silicon: `qwen3.5:4b`, `gemma3:4b`, `qwen2.5`.

### 3. Launch MNEMOSYNE
```bash
chmod +x start.sh
./start.sh
```
Open **http://127.0.0.1:5173** in your browser.
FastAPI interactive API documentation is available at **http://127.0.0.1:8000/docs**.

---

## Manual Setup

### Backend
```bash
cd backend
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
PYTHONPATH=. .venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000
```

### Frontend
```bash
cd frontend
npm install
npm run dev
```

---

## Running Tests
```bash
cd backend
PYTHONPATH=. .venv/bin/pytest -v tests/
```

---

## Privacy & Offline Operation
- MNEMOSYNE binds to `127.0.0.1` by default and never sends documents or queries to cloud AI APIs.
- Internet access is only needed when installing dependencies or pulling new models via Ollama.
- Full local backup and restore (SQLite + Qdrant + original files) is available under **Settings**.
