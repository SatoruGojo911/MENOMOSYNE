# MNEMOSYNE Troubleshooting Guide

## 1. Ollama shows "Disconnected"
- Verify Ollama is running: `curl http://127.0.0.1:11434/api/version`
- Start Ollama manually: `ollama serve`
- Check **Model Studio** and click **Refresh**.

## 2. Embedding Dimension Mismatch Error
- If you switch embedding models (e.g., from `nomic-embed-text` at 768 dims to `mxbai-embed-large` at 1024 dims), MNEMOSYNE blocks mixing incompatible vectors in Qdrant.
- Go to **RAG Configuration** and click **Re-index All Documents** to rebuild the Qdrant collection cleanly.

## 3. Slow Generation or High Memory Usage on 8–16 GB Macs
- Use a 3B–4B quantized chat model (`llama3.2:latest` or `qwen3.5:4b`).
- Lower **Context Length** in **RAG Configuration** to `4096` (default) or `2048`.
- Switch to the **Fast & Light** preset in **RAG Configuration**.

## 4. Scanned PDFs Not Extracting Text
- Ensure **Enable Local OCR for Scanned PDFs** is checked in **RAG Configuration** (Advanced Mode).
- macOS uses Apple Vision (`ocrmac`) automatically; for additional OCR fallback, you can install Tesseract via `brew install tesseract`.

## 5. Resetting or Restoring Data
- Local data lives in `backend/data/` (`mnemosyne.db`, `qdrant/`, `uploads/`, `backups/`).
- Use **Settings → Backup & Restore** to create and restore zip snapshots.
