#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$ROOT_DIR/backend"
FRONTEND_DIR="$ROOT_DIR/frontend"

echo "=========================================="
echo "  MNEMOSYNE — Your Personal Knowledge Archive"
echo "=========================================="

# Check Ollama
if ! curl -sf http://127.0.0.1:11434/api/version >/dev/null 2>&1; then
  if command -v ollama >/dev/null 2>&1; then
    echo "[1/3] Starting local Ollama server..."
    ollama serve >/tmp/mnemosyne-ollama.log 2>&1 &
    OLLAMA_PID=$!
    sleep 2
  else
    echo "[!] Warning: Ollama is not installed or not in PATH."
    echo "    Install from https://ollama.com and run 'ollama serve'."
  fi
else
  echo "[1/3] Ollama is already running on 127.0.0.1:11434."
fi

# Start Backend
echo "[2/3] Starting FastAPI backend on http://127.0.0.1:8000..."
cd "$BACKEND_DIR"
PYTHONPATH=. "$BACKEND_DIR/.venv/bin/uvicorn" app.main:app --host 127.0.0.1 --port 8000 &
BACKEND_PID=$!

# Start Frontend
echo "[3/3] Starting Vite frontend on http://127.0.0.1:5173..."
cd "$FRONTEND_DIR"
npm run dev -- --host 127.0.0.1 --port 5173 &
FRONTEND_PID=$!

cleanup() {
  echo ""
  echo "Shutting down MNEMOSYNE..."
  kill "$FRONTEND_PID" 2>/dev/null || true
  kill "$BACKEND_PID" 2>/dev/null || true
  if [[ -n "${OLLAMA_PID:-}" ]]; then
    kill "$OLLAMA_PID" 2>/dev/null || true
  fi
  exit 0
}

trap cleanup INT TERM

echo ""
echo "MNEMOSYNE is ready:"
echo "  Web UI : http://127.0.0.1:5173"
echo "  API    : http://127.0.0.1:8000/docs"
echo "Press Ctrl+C to stop."

wait
