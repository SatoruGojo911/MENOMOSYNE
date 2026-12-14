"""Comprehensive unit and integration tests for MNEMOSYNE."""

import io
import os
import tempfile
from pathlib import Path

import pymupdf
import pytest
from docx import Document as DocxDoc
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw

from app.core.config import get_settings
from app.db.database import init_db
from app.services.chunking_service import chunk_pages
from app.services.document_processor import extract_document
from app.services.qdrant_service import QdrantService
from app.services.reranking_service import reranking_service


def test_pdf_extraction_and_chunking(tmp_path: Path):
    pdf_path = tmp_path / "sample.pdf"
    doc = pymupdf.open()
    p1 = doc.new_page()
    p1.insert_text((72, 72), "MNEMOSYNE is a local-first personal knowledge archive. Page one content.")
    p2 = doc.new_page()
    p2.insert_text((72, 72), "Qdrant stores dense vectors locally on disk for private semantic retrieval.")
    doc.save(str(pdf_path))
    doc.close()

    res = extract_document(pdf_path, "pdf", ocr_enabled=False)
    assert res.page_count == 2
    assert len(res.pages) == 2
    assert res.pages[0].page_number == 1
    assert "MNEMOSYNE" in res.pages[0].text
    assert res.pages[1].page_number == 2

    chunks = chunk_pages(res.pages, file_type="pdf", chunk_size=200, chunk_overlap=20)
    assert len(chunks) >= 2
    assert chunks[0].page_number == 1
    assert chunks[1].page_number == 2


def test_scanned_pdf_ocr(tmp_path: Path):
    """Create an image-only PDF and verify local OCR extracts text."""
    img = Image.new("RGB", (800, 200), color="white")
    draw = ImageDraw.Draw(img)
    draw.text((40, 80), "MNEMOSYNE OCR TEST 2026", fill="black")
    buf = io.BytesIO()
    img.save(buf, format="PNG")

    pdf_path = tmp_path / "scanned.pdf"
    doc = pymupdf.open()
    page = doc.new_page(width=800, height=200)
    page.insert_image(page.rect, stream=buf.getvalue())
    doc.save(str(pdf_path))
    doc.close()

    res = extract_document(pdf_path, "pdf", ocr_enabled=True)
    assert res.page_count == 1
    assert res.ocr_pages == 1
    assert "MNEMOSYNE" in res.pages[0].text.upper()


def test_docx_extraction(tmp_path: Path):
    docx_path = tmp_path / "notes.docx"
    d = DocxDoc()
    d.add_paragraph("Project Mnemosyne Architecture Notes")
    d.add_paragraph("Uses SQLite for metadata and Qdrant for local vector persistence.")
    d.save(str(docx_path))

    res = extract_document(docx_path, "docx")
    assert len(res.pages) == 1
    assert "Architecture Notes" in res.pages[0].text


def test_qdrant_local_crud_and_filtering(tmp_path: Path):
    q = QdrantService(path=str(tmp_path / "qdrant_test"))
    try:
        points = [
            {
                "id": "11111111-1111-1111-1111-111111111111",
                "vector": [1.0, 0.0, 0.0, 0.0],
                "payload": {
                    "document_id": "doc-1",
                    "library_id": "lib-a",
                    "original_filename": "alpha.pdf",
                    "file_type": "pdf",
                    "page_number": 1,
                    "chunk_index": 0,
                    "content": "Alpha library secret fact.",
                },
            },
            {
                "id": "22222222-2222-2222-2222-222222222222",
                "vector": [0.9, 0.1, 0.0, 0.0],
                "payload": {
                    "document_id": "doc-2",
                    "library_id": "lib-b",
                    "original_filename": "beta.pdf",
                    "file_type": "pdf",
                    "page_number": 1,
                    "chunk_index": 0,
                    "content": "Beta library fact.",
                },
            },
        ]
        q.upsert_chunks(points, vector_size=4)

        # Filter by library_id
        hits = q.search(query_vector=[1.0, 0.0, 0.0, 0.0], top_k=5, library_ids=["lib-a"])
        assert len(hits) == 1
        assert hits[0]["document_id"] == "doc-1"

        # Delete document vectors
        q.delete_document_vectors("doc-1")
        hits_after = q.search(query_vector=[1.0, 0.0, 0.0, 0.0], top_k=5)
        assert len(hits_after) == 1
        assert hits_after[0]["document_id"] == "doc-2"
    finally:
        q.close()


def test_reranking_prefers_exact_match():
    candidates = [
        {"chunk_id": "1", "score": 0.70, "content": "General discussion about storage systems."},
        {"chunk_id": "2", "score": 0.68, "content": "Qdrant persistent storage mode on Apple Silicon."},
    ]
    ranked = reranking_service.rerank("Qdrant persistent storage", candidates, top_k=2)
    assert ranked[0]["chunk_id"] == "2"


def test_fastapi_libraries_and_health():
    from app.main import app

    with TestClient(app) as client:
        r = client.get("/api/health")
        assert r.status_code == 200
        assert r.json()["app"] == "MNEMOSYNE"

        libs = client.get("/api/libraries")
        assert libs.status_code == 200
        assert len(libs.json()["libraries"]) >= 1

        created = client.post(
            "/api/libraries",
            json={"name": "Test Research Lib", "description": "Temp test", "color": "#b8944f"},
        )
        assert created.status_code == 201
        lib_id = created.json()["id"]

        deleted = client.delete(f"/api/libraries/{lib_id}")
        assert deleted.status_code == 200
