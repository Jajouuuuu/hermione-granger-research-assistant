import hashlib
import json
import os
import shutil
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

PDF_NAME = "paper.pdf"
META_NAME = "meta.json"


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class DocumentNotFound(Exception):
    pass


class DocumentStore:
    def __init__(self, root: Path):
        self.root = Path(root) / "documents"
        self.root.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()

    def _dir(self, doc_id: str) -> Path:
        if not doc_id.isalnum():
            raise DocumentNotFound(doc_id)
        return self.root / doc_id

    def exists(self, doc_id: str) -> bool:
        return (self._dir(doc_id) / META_NAME).exists()

    def require(self, doc_id: str) -> Path:
        path = self._dir(doc_id)
        if not (path / META_NAME).exists():
            raise DocumentNotFound(doc_id)
        return path

    def pdf_path(self, doc_id: str) -> Path:
        return self.require(doc_id) / PDF_NAME

    def create(self, data: bytes, filename: str) -> tuple[dict, bool]:
        doc_id = hashlib.sha256(data).hexdigest()[:16]
        path = self._dir(doc_id)
        with self._lock:
            if (path / META_NAME).exists():
                return self.get_meta(doc_id), False
            path.mkdir(parents=True, exist_ok=True)
            (path / PDF_NAME).write_bytes(data)
            meta = {
                "id": doc_id,
                "filename": filename,
                "title": Path(filename).stem,
                "added_at": now_iso(),
                "size": len(data),
            }
            self._write(path / META_NAME, meta)
            return meta, True

    def delete(self, doc_id: str) -> None:
        path = self.require(doc_id)
        with self._lock:
            shutil.rmtree(path)

    def list(self) -> list[dict]:
        items = []
        for child in self.root.iterdir():
            meta_file = child / META_NAME
            if meta_file.exists():
                items.append(self._read(meta_file, {}))
        return sorted(items, key=lambda m: m.get("added_at", ""), reverse=True)

    def get_meta(self, doc_id: str) -> dict:
        return self._read(self.require(doc_id) / META_NAME, {})

    def update_meta(self, doc_id: str, **changes: Any) -> dict:
        return self.update_json(doc_id, META_NAME, lambda meta: {**meta, **changes})

    def read_json(self, doc_id: str, name: str, default: Any = None) -> Any:
        return self._read(self.require(doc_id) / name, default)

    def write_json(self, doc_id: str, name: str, data: Any) -> None:
        path = self.require(doc_id) / name
        with self._lock:
            self._write(path, data)

    def update_json(self, doc_id: str, name: str, fn: Callable[[Any], Any], default: Any = None) -> Any:
        path = self.require(doc_id) / name
        with self._lock:
            current = self._read(path, default)
            updated = fn(current)
            self._write(path, updated)
            return updated

    def remove_json(self, doc_id: str, name: str) -> None:
        path = self.require(doc_id) / name
        with self._lock:
            path.unlink(missing_ok=True)

    def read_shared(self, name: str, default: Any = None) -> Any:
        return self._read(self.root.parent / name, default)

    def update_shared(self, name: str, fn: Callable[[Any], Any], default: Any = None) -> Any:
        path = self.root.parent / name
        with self._lock:
            updated = fn(self._read(path, default))
            self._write(path, updated)
            return updated

    @staticmethod
    def _read(path: Path, default: Any) -> Any:
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except FileNotFoundError:
            return default

    @staticmethod
    def _write(path: Path, data: Any) -> None:
        tmp = path.with_suffix(path.suffix + ".tmp")
        tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
        os.replace(tmp, path)
