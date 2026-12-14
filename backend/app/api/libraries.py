"""Knowledge Library management endpoints."""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.db.database import get_db
from app.db.models import Document, Library
from app.schemas.api import LibraryCreate, LibraryUpdate
from app.services.qdrant_service import qdrant_service

router = APIRouter(prefix="/libraries", tags=["Libraries"])


@router.get("")
def list_libraries(db: Session = Depends(get_db)):
    """List all knowledge libraries with document and chunk counts."""
    libs = db.query(Library).order_by(Library.created_at.asc()).all()
    results = []
    for lib in libs:
        doc_count = db.query(func.count(Document.id)).filter(Document.library_id == lib.id).scalar() or 0
        chunk_count = (
            db.query(func.coalesce(func.sum(Document.chunk_count), 0))
            .filter(Document.library_id == lib.id)
            .scalar()
            or 0
        )
        results.append({
            "id": lib.id,
            "name": lib.name,
            "description": lib.description,
            "color": lib.color,
            "document_count": doc_count,
            "chunk_count": int(chunk_count),
            "created_at": lib.created_at.isoformat(),
            "updated_at": lib.updated_at.isoformat(),
        })
    return {"libraries": results}


@router.post("", status_code=201)
def create_library(payload: LibraryCreate, db: Session = Depends(get_db)):
    """Create a new knowledge library."""
    existing = db.query(Library).filter(func.lower(Library.name) == payload.name.strip().lower()).first()
    if existing:
        raise HTTPException(status_code=409, detail=f"Library '{payload.name}' already exists.")
    lib = Library(
        name=payload.name.strip(),
        description=payload.description.strip(),
        color=payload.color,
    )
    db.add(lib)
    db.commit()
    db.refresh(lib)
    return {
        "id": lib.id,
        "name": lib.name,
        "description": lib.description,
        "color": lib.color,
        "document_count": 0,
        "chunk_count": 0,
        "created_at": lib.created_at.isoformat(),
        "updated_at": lib.updated_at.isoformat(),
    }


@router.put("/{library_id}")
def update_library(library_id: str, payload: LibraryUpdate, db: Session = Depends(get_db)):
    """Rename or update a knowledge library."""
    lib = db.query(Library).filter(Library.id == library_id).first()
    if not lib:
        raise HTTPException(status_code=404, detail="Library not found")

    if payload.name is not None:
        new_name = payload.name.strip()
        dup = (
            db.query(Library)
            .filter(func.lower(Library.name) == new_name.lower(), Library.id != library_id)
            .first()
        )
        if dup:
            raise HTTPException(status_code=409, detail=f"Library '{new_name}' already exists.")
        lib.name = new_name
    if payload.description is not None:
        lib.description = payload.description.strip()
    if payload.color is not None:
        lib.color = payload.color

    db.commit()
    db.refresh(lib)
    return {
        "id": lib.id,
        "name": lib.name,
        "description": lib.description,
        "color": lib.color,
        "created_at": lib.created_at.isoformat(),
        "updated_at": lib.updated_at.isoformat(),
    }


@router.delete("/{library_id}")
def delete_library(library_id: str, db: Session = Depends(get_db)):
    """Delete a library and its documents/vectors."""
    lib = db.query(Library).filter(Library.id == library_id).first()
    if not lib:
        raise HTTPException(status_code=404, detail="Library not found")

    total_libs = db.query(func.count(Library.id)).scalar() or 0
    if total_libs <= 1:
        raise HTTPException(status_code=400, detail="Cannot delete the last remaining library.")

    # Clean up vectors and original files for all documents in this library
    from pathlib import Path
    for doc in lib.documents:
        qdrant_service.delete_document_vectors(doc.id)
        p = Path(doc.source_path)
        if p.exists():
            p.unlink(missing_ok=True)

    db.delete(lib)
    db.commit()
    return {"deleted": True, "id": library_id}
