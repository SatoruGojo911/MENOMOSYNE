"""End-to-end live RAG workflow test using real PDF, Ollama, and Qdrant."""

import io
import time
import uuid
import pymupdf
from fastapi.testclient import TestClient

from app.main import app


def _make_test_pdf() -> bytes:
    doc = pymupdf.open()
    p1 = doc.new_page()
    p1.insert_textbox(
        pymupdf.Rect(72, 72, 520, 720),
        "MNEMOSYNE Archive Policy: All personal notes are stored in local SQLite and Qdrant databases. "
        "The project mascot is the Owl of Athens.",
    )
    p2 = doc.new_page()
    p2.insert_textbox(
        pymupdf.Rect(72, 72, 520, 720),
        "Encryption & Retention Standard: Backups are saved as timestamped zip archives in data/backups. "
        "The secret verification code for the 2026 audit is OLYMPUS-749.",
    )
    buf = io.BytesIO()
    doc.save(buf)
    doc.close()
    return buf.getvalue()


def test_end_to_end_pdf_rag_workflow():
    pdf_bytes = _make_test_pdf()
    lib_name = f"E2E Verification {uuid.uuid4().hex[:6]}"
    lib_id = None
    doc_id = None
    conv_id = None

    with TestClient(app) as client:
        try:
            # 1. Verify Ollama & system status
            status = client.get("/api/system/status")
            assert status.status_code == 200
            assert status.json()["ollama"]["connected"] is True

            # 2. Create a dedicated library
            lib_resp = client.post(
                "/api/libraries",
                json={"name": lib_name, "description": "E2E test", "color": "#8b7ec8"},
            )
            assert lib_resp.status_code == 201
            lib_id = lib_resp.json()["id"]

            # 3. Upload real PDF
            upload_resp = client.post(
                "/api/documents/upload",
                files={"files": ("mnemosyne_audit_2026.pdf", pdf_bytes, "application/pdf")},
                data={"library_id": lib_id, "allow_duplicates": "true"},
            )
            assert upload_resp.status_code == 201
            uploaded = upload_resp.json()["uploaded"]
            assert len(uploaded) == 1
            doc_id = uploaded[0]["id"]

            # 4. Wait for background ingestion to finish
            st = {}
            for _ in range(30):
                st = client.get(f"/api/documents/{doc_id}/status").json()
                if st["indexing_status"] in ("indexed", "failed"):
                    break
                time.sleep(0.5)
            assert st["indexing_status"] == "indexed", f"Ingestion failed: {st}"
            assert st["chunk_count"] >= 2

            # 5. Hybrid search verification
            search_resp = client.post(
                "/api/search",
                json={"query": "secret verification code 2026 audit", "mode": "hybrid", "library_ids": [lib_id]},
            )
            assert search_resp.status_code == 200
            results = search_resp.json()["results"]
            assert len(results) >= 1
            assert "OLYMPUS-749" in results[0]["content"]

            # 6. RAG Chat & citation verification
            chat_resp = client.post(
                "/api/chat",
                json={
                    "message": "What is the secret verification code for the 2026 audit?",
                    "library_ids": [lib_id],
                },
            )
            assert chat_resp.status_code == 200
            chat_data = chat_resp.json()
            conv_id = chat_data["conversation_id"]
            msg = chat_data["message"]
            assert "OLYMPUS-749" in msg["content"]
            assert msg["evidence_sufficient"] is True
            assert len(msg["citations"]) >= 1
            assert msg["citations"][0]["filename"] == "mnemosyne_audit_2026.pdf"
            assert msg["citations"][0]["page_number"] == 2

            # 7. Streaming SSE chat verification
            with client.stream(
                "POST",
                "/api/chat/stream",
                json={
                    "conversation_id": conv_id,
                    "message": "What is the project mascot?",
                    "library_ids": [lib_id],
                },
            ) as stream_resp:
                assert stream_resp.status_code == 200
                raw_stream = "".join(stream_resp.iter_text())
                assert "event: citations" in raw_stream
                assert "event: token" in raw_stream
                assert "event: done" in raw_stream

            # 8. Backup creation
            backup_resp = client.post("/api/backup")
            assert backup_resp.status_code == 200
            assert backup_resp.json()["filename"].endswith(".zip")
        finally:
            if doc_id:
                client.delete(f"/api/documents/{doc_id}")
            if lib_id:
                client.delete(f"/api/libraries/{lib_id}")
            if conv_id:
                client.delete(f"/api/conversations/{conv_id}")
