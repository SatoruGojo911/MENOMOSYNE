"""Document extraction, normalization, and OCR service for MNEMOSYNE."""

import csv
import hashlib
import io
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List, Optional

import pymupdf
from bs4 import BeautifulSoup
from docx import Document as DocxDocument
from openpyxl import load_workbook
from PIL import Image
from pptx import Presentation

from app.core.logging import logger


SUPPORTED_EXTENSIONS = {
    ".pdf": "pdf",
    ".docx": "docx",
    ".txt": "txt",
    ".md": "markdown",
    ".markdown": "markdown",
    ".csv": "csv",
    ".xlsx": "xlsx",
    ".pptx": "pptx",
    ".html": "html",
    ".htm": "html",
}


@dataclass
class ExtractedPage:
    """Represents extracted text from a single page/slide/section."""
    page_number: Optional[int]
    text: str
    ocr_used: bool = False


@dataclass
class ExtractionResult:
    """Result of extracting text and metadata from a document."""
    pages: List[ExtractedPage]
    page_count: int
    ocr_pages: int
    metadata: Dict[str, Any]


def compute_sha256(file_path: Path) -> str:
    """Compute SHA-256 hash of a file."""
    hasher = hashlib.sha256()
    with open(file_path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            hasher.update(chunk)
    return hasher.hexdigest()


def sanitize_filename(filename: str) -> str:
    """Sanitize a filename to prevent path traversal."""
    name = Path(filename).name
    name = re.sub(r"[^\w\-. ()\[\]]+", "_", name).strip()
    return name or "document"


def validate_file_extension(filename: str) -> str:
    """Validate and return normalized file type."""
    ext = Path(filename).suffix.lower()
    if ext not in SUPPORTED_EXTENSIONS:
        supported = ", ".join(sorted(SUPPORTED_EXTENSIONS.keys()))
        raise ValueError(f"Unsupported file type '{ext}'. Supported types: {supported}")
    return SUPPORTED_EXTENSIONS[ext]


def normalize_text(text: str) -> str:
    """Normalize whitespace and control characters while preserving paragraph breaks."""
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", "", text)
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def _ocr_image(image: Image.Image) -> str:
    """Run local OCR on a PIL Image using macOS Vision (ocrmac) or pytesseract fallback."""
    try:
        from ocrmac import ocrmac
        annotations = ocrmac.OCR(image).recognize()
        lines = [item[0] for item in annotations if item and item[0]]
        if lines:
            return "\n".join(lines)
    except Exception as exc:
        logger.debug(f"ocrmac OCR fallback check: {exc}")

    try:
        import pytesseract
        return pytesseract.image_to_string(image)
    except Exception as exc:
        logger.warning(f"OCR unavailable or failed: {exc}")
        return ""


def _extract_pdf(file_path: Path, ocr_enabled: bool = True) -> ExtractionResult:
    doc = pymupdf.open(str(file_path))
    pages: List[ExtractedPage] = []
    ocr_pages = 0
    meta = {
        "title": doc.metadata.get("title") or "",
        "author": doc.metadata.get("author") or "",
    }
    try:
        for idx, page in enumerate(doc):
            text = normalize_text(page.get_text("text") or "")
            used_ocr = False
            if ocr_enabled and len(text) < 25:
                pix = page.get_pixmap(dpi=200)
                img = Image.open(io.BytesIO(pix.tobytes("png")))
                ocr_text = normalize_text(_ocr_image(img))
                if len(ocr_text) > len(text):
                    text = ocr_text
                    used_ocr = True
                    ocr_pages += 1
            if text:
                pages.append(ExtractedPage(page_number=idx + 1, text=text, ocr_used=used_ocr))
        page_count = len(doc)
    finally:
        doc.close()

    return ExtractionResult(pages=pages, page_count=page_count, ocr_pages=ocr_pages, metadata=meta)


def _extract_docx(file_path: Path) -> ExtractionResult:
    doc = DocxDocument(str(file_path))
    parts: List[str] = []
    for para in doc.paragraphs:
        if para.text.strip():
            parts.append(para.text.strip())
    for table in doc.tables:
        for row in table.rows:
            cells = [c.text.strip() for c in row.cells if c.text.strip()]
            if cells:
                parts.append(" | ".join(cells))
    text = normalize_text("\n\n".join(parts))
    pages = [ExtractedPage(page_number=1, text=text)] if text else []
    return ExtractionResult(pages=pages, page_count=1, ocr_pages=0, metadata={})


def _extract_text_file(file_path: Path) -> ExtractionResult:
    try:
        raw = file_path.read_text(encoding="utf-8")
    except UnicodeDecodeError:
        raw = file_path.read_text(encoding="latin-1", errors="replace")
    text = normalize_text(raw)
    pages = [ExtractedPage(page_number=1, text=text)] if text else []
    return ExtractionResult(pages=pages, page_count=1, ocr_pages=0, metadata={})


def _extract_csv(file_path: Path) -> ExtractionResult:
    try:
        raw = file_path.read_text(encoding="utf-8")
    except UnicodeDecodeError:
        raw = file_path.read_text(encoding="latin-1", errors="replace")
    reader = csv.reader(io.StringIO(raw))
    rows = list(reader)
    if not rows:
        return ExtractionResult(pages=[], page_count=1, ocr_pages=0, metadata={})
    headers = rows[0]
    lines: List[str] = []
    for row in rows[1:]:
        pairs = [f"{headers[i]}: {row[i]}" for i in range(min(len(headers), len(row))) if row[i].strip()]
        if pairs:
            lines.append(" | ".join(pairs))
    if not lines and headers:
        lines.append(" | ".join(headers))
    text = normalize_text("\n".join(lines))
    pages = [ExtractedPage(page_number=1, text=text)] if text else []
    return ExtractionResult(pages=pages, page_count=1, ocr_pages=0, metadata={"row_count": max(0, len(rows) - 1)})


def _extract_xlsx(file_path: Path) -> ExtractionResult:
    wb = load_workbook(filename=str(file_path), read_only=True, data_only=True)
    pages: List[ExtractedPage] = []
    try:
        for idx, sheet_name in enumerate(wb.sheetnames):
            ws = wb[sheet_name]
            rows = list(ws.iter_rows(values_only=True))
            if not rows:
                continue
            headers = [str(h) if h is not None else f"Col{i+1}" for i, h in enumerate(rows[0])]
            lines = [f"Sheet: {sheet_name}"]
            for row in rows[1:]:
                pairs = [
                    f"{headers[i]}: {row[i]}"
                    for i in range(min(len(headers), len(row)))
                    if row[i] is not None and str(row[i]).strip()
                ]
                if pairs:
                    lines.append(" | ".join(pairs))
            text = normalize_text("\n".join(lines))
            if text:
                pages.append(ExtractedPage(page_number=idx + 1, text=text))
    finally:
        wb.close()
    return ExtractionResult(pages=pages, page_count=max(1, len(pages)), ocr_pages=0, metadata={})


def _extract_pptx(file_path: Path) -> ExtractionResult:
    prs = Presentation(str(file_path))
    pages: List[ExtractedPage] = []
    for idx, slide in enumerate(prs.slides):
        parts: List[str] = []
        for shape in slide.shapes:
            if hasattr(shape, "text") and shape.text.strip():
                parts.append(shape.text.strip())
        if slide.has_notes_slide and slide.notes_slide.notes_text_frame:
            notes = slide.notes_slide.notes_text_frame.text.strip()
            if notes:
                parts.append(f"Notes: {notes}")
        text = normalize_text("\n\n".join(parts))
        if text:
            pages.append(ExtractedPage(page_number=idx + 1, text=text))
    return ExtractionResult(pages=pages, page_count=len(prs.slides), ocr_pages=0, metadata={})


def _extract_html(file_path: Path) -> ExtractionResult:
    try:
        raw = file_path.read_text(encoding="utf-8")
    except UnicodeDecodeError:
        raw = file_path.read_text(encoding="latin-1", errors="replace")
    soup = BeautifulSoup(raw, "lxml")
    for tag in soup(["script", "style", "noscript", "svg"]):
        tag.decompose()
    title = soup.title.string.strip() if soup.title and soup.title.string else ""
    text = normalize_text(soup.get_text(separator="\n"))
    pages = [ExtractedPage(page_number=1, text=text)] if text else []
    return ExtractionResult(pages=pages, page_count=1, ocr_pages=0, metadata={"title": title})


def extract_document(file_path: Path, file_type: str, ocr_enabled: bool = True) -> ExtractionResult:
    """Extract text and page-level metadata from a supported document."""
    if file_type == "pdf":
        return _extract_pdf(file_path, ocr_enabled=ocr_enabled)
    if file_type == "docx":
        return _extract_docx(file_path)
    if file_type in ("txt", "markdown"):
        return _extract_text_file(file_path)
    if file_type == "csv":
        return _extract_csv(file_path)
    if file_type == "xlsx":
        return _extract_xlsx(file_path)
    if file_type == "pptx":
        return _extract_pptx(file_path)
    if file_type == "html":
        return _extract_html(file_path)
    raise ValueError(f"Unsupported file type: {file_type}")
