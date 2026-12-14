"""Local backup and restore service for MNEMOSYNE."""

import shutil
import sqlite3
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List

from app.core.config import get_settings
from app.core.logging import logger
from app.db.database import engine
from app.services.qdrant_service import qdrant_service


def _safe_backup_path(filename: str) -> Path:
    settings = get_settings()
    clean_name = Path(filename).name
    if not clean_name.endswith(".zip"):
        raise ValueError("Backup file must be a .zip archive")
    target = (settings.backups_path / clean_name).resolve()
    if target.parent != settings.backups_path.resolve():
        raise ValueError("Invalid backup filename")
    return target


def create_backup() -> Dict[str, Any]:
    """Create a full local backup of SQLite, Qdrant, and original uploaded files."""
    settings = get_settings()
    settings.ensure_directories()
    ts = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    backup_name = f"mnemosyne_backup_{ts}.zip"
    backup_path = settings.backups_path / backup_name

    # Consistent SQLite snapshot
    temp_db = settings.backups_path / f".tmp_db_{ts}.db"
    src_conn = sqlite3.connect(str(settings.sqlite_path))
    dst_conn = sqlite3.connect(str(temp_db))
    try:
        src_conn.backup(dst_conn)
    finally:
        dst_conn.close()
        src_conn.close()

    try:
        with zipfile.ZipFile(backup_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            zf.write(temp_db, arcname="mnemosyne.db")

            for folder_name, folder_path in [("uploads", settings.uploads_path), ("qdrant", settings.qdrant_path)]:
                if folder_path.exists():
                    for item in folder_path.rglob("*"):
                        if item.is_file():
                            rel = item.relative_to(folder_path)
                            zf.write(item, arcname=f"{folder_name}/{rel}")
    finally:
        if temp_db.exists():
            temp_db.unlink()

    stat = backup_path.stat()
    logger.info(f"Created backup {backup_name} ({stat.st_size} bytes)")
    return {
        "filename": backup_name,
        "size": stat.st_size,
        "created_at": datetime.fromtimestamp(stat.st_mtime, tz=timezone.utc).isoformat(),
    }


def list_backups() -> List[Dict[str, Any]]:
    """List available local backups."""
    settings = get_settings()
    settings.ensure_directories()
    items = []
    for p in sorted(settings.backups_path.glob("*.zip"), key=lambda x: x.stat().st_mtime, reverse=True):
        st = p.stat()
        items.append({
            "filename": p.name,
            "size": st.st_size,
            "created_at": datetime.fromtimestamp(st.st_mtime, tz=timezone.utc).isoformat(),
        })
    return items


def restore_backup(filename: str) -> Dict[str, Any]:
    """Restore SQLite, uploads, and Qdrant from a local backup archive."""
    settings = get_settings()
    backup_path = _safe_backup_path(filename)
    if not backup_path.exists():
        raise FileNotFoundError(f"Backup '{filename}' not found")

    # Release locks
    qdrant_service.close()
    engine.dispose()

    extract_tmp = settings.backups_path / ".restore_tmp"
    if extract_tmp.exists():
        shutil.rmtree(extract_tmp)
    extract_tmp.mkdir(parents=True, exist_ok=True)

    try:
        with zipfile.ZipFile(backup_path, "r") as zf:
            for member in zf.namelist():
                member_path = (extract_tmp / member).resolve()
                if not str(member_path).startswith(str(extract_tmp.resolve())):
                    raise ValueError("Unsafe path in backup archive")
            zf.extractall(extract_tmp)

        db_src = extract_tmp / "mnemosyne.db"
        if db_src.exists():
            shutil.copy2(db_src, settings.sqlite_path)

        for folder_name, target_dir in [("uploads", settings.uploads_path), ("qdrant", settings.qdrant_path)]:
            src_dir = extract_tmp / folder_name
            if target_dir.exists():
                shutil.rmtree(target_dir)
            target_dir.mkdir(parents=True, exist_ok=True)
            if src_dir.exists():
                shutil.copytree(src_dir, target_dir, dirs_exist_ok=True)
    finally:
        if extract_tmp.exists():
            shutil.rmtree(extract_tmp)

    logger.info(f"Restored backup from {filename}")
    return {"restored": True, "filename": filename}
