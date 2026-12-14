"""Document-aware text chunking service using LangChain text splitters."""

from dataclasses import dataclass
from typing import List, Optional
from langchain_text_splitters import (
    CharacterTextSplitter,
    MarkdownHeaderTextSplitter,
    RecursiveCharacterTextSplitter,
)

from app.services.document_processor import ExtractedPage


@dataclass
class TextChunk:
    """A single chunk with preserved page-level provenance."""
    chunk_index: int
    page_number: Optional[int]
    content: str
    char_count: int


def chunk_pages(
    pages: List[ExtractedPage],
    file_type: str,
    chunk_size: int = 800,
    chunk_overlap: int = 120,
    strategy: str = "recursive",
) -> List[TextChunk]:
    """Split extracted pages into overlapping chunks while preserving page numbers."""
    chunks: List[TextChunk] = []
    idx = 0

    if strategy == "fixed":
        splitter = CharacterTextSplitter(
            separator="\n",
            chunk_size=chunk_size,
            chunk_overlap=chunk_overlap,
        )
        for page in pages:
            for piece in splitter.split_text(page.text):
                cleaned = piece.strip()
                if cleaned:
                    chunks.append(
                        TextChunk(
                            chunk_index=idx,
                            page_number=page.page_number,
                            content=cleaned,
                            char_count=len(cleaned),
                        )
                    )
                    idx += 1
        return chunks

    if strategy == "markdown" or file_type == "markdown":
        md_splitter = MarkdownHeaderTextSplitter(
            headers_to_split_on=[("#", "h1"), ("##", "h2"), ("###", "h3")],
            strip_headers=False,
        )
        rec_splitter = RecursiveCharacterTextSplitter(
            chunk_size=chunk_size,
            chunk_overlap=chunk_overlap,
            separators=["\n\n", "\n", ". ", " ", ""],
        )
        for page in pages:
            md_docs = md_splitter.split_text(page.text)
            for md_doc in md_docs:
                for piece in rec_splitter.split_text(md_doc.page_content):
                    cleaned = piece.strip()
                    if cleaned:
                        chunks.append(
                            TextChunk(
                                chunk_index=idx,
                                page_number=page.page_number,
                                content=cleaned,
                                char_count=len(cleaned),
                            )
                        )
                        idx += 1
        return chunks

    # Default: recursive document-aware splitting
    rec_splitter = RecursiveCharacterTextSplitter(
        chunk_size=chunk_size,
        chunk_overlap=chunk_overlap,
        separators=["\n\n", "\n", ". ", "? ", "! ", "; ", ", ", " ", ""],
    )
    for page in pages:
        for piece in rec_splitter.split_text(page.text):
            cleaned = piece.strip()
            if cleaned:
                chunks.append(
                    TextChunk(
                        chunk_index=idx,
                        page_number=page.page_number,
                        content=cleaned,
                        char_count=len(cleaned),
                    )
                )
                idx += 1

    return chunks
