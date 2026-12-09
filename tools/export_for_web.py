import argparse
import base64
import json
from datetime import datetime, timezone
from pathlib import Path

DOCS = {
    "layout.json": "layout",
    "references.json": "references",
    "quiz.json": "quiz",
    "chat.json": "chat",
}


def read(path: Path, default=None):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return default


def paper_record(meta: dict) -> dict:
    info = meta.get("metadata") or {}
    metadata = None
    if info:
        metadata = {
            "title": info.get("title", ""),
            "authors": info.get("authors", []),
            "year": info.get("year", 0),
            "journal": info.get("journal", ""),
            "volume": "",
            "issue": "",
            "pages": "",
            "publisher": "",
            "doi": info.get("doi", "") or meta.get("doi", ""),
            "type": "article",
            "url": "",
            "keywords": [],
            "abstract": "",
            "summary": info.get("abstract_fr", ""),
            "citekey": "",
        }
    record = {
        "id": meta["id"],
        "filename": meta.get("filename", ""),
        "title": meta.get("title", ""),
        "added_at": meta.get("added_at", ""),
        "size": meta.get("size", 0),
        "pages": meta.get("pages", 0),
        "doi": meta.get("doi", ""),
        "metadata": metadata,
        "category": meta.get("category"),
        "category_auto": meta.get("category_auto", False),
        "has_pdf": True,
        "read_status": "done" if meta.get("quiz_passed") else "reading",
    }
    for key in ("quiz_passed", "anytype"):
        if meta.get(key):
            record[key] = meta[key]
    return record


def vocabulary(entries: list[dict]) -> list[dict]:
    converted = []
    for entry in entries:
        entry = dict(entry)
        entry["term_target"] = entry.pop("term_fr", "")
        entry["lang"] = "fr"
        if entry.get("side") == "fr":
            entry["side"] = "target"
        converted.append(entry)
    return converted


def synthesis(data: dict) -> dict:
    data = dict(data)
    data["title_translated"] = data.pop("title_fr", "")
    data["lang"] = "fr"
    return data


def export(data_dir: Path, output: Path) -> None:
    records, files = [], []
    categories = read(data_dir / "categories.json")
    if categories:
        records.append({"id": "categories", "kind": "categories", "paper_id": None, "data": categories})

    documents = sorted((data_dir / "documents").glob("*/meta.json"))
    for meta_path in documents:
        folder = meta_path.parent
        meta = read(meta_path)
        doc_id = meta["id"]
        records.append({"id": doc_id, "kind": "paper", "paper_id": None, "data": paper_record(meta)})
        for name, kind in DOCS.items():
            value = read(folder / name)
            if value is not None:
                records.append({"id": f"{doc_id}/{kind}", "kind": "doc", "paper_id": doc_id, "data": value})
        translations = read(folder / "translations.json")
        if translations:
            records.append({"id": f"{doc_id}/translations", "kind": "doc", "paper_id": doc_id, "data": {"fr": translations}})
        entries = read(folder / "vocabulary.json")
        if entries:
            records.append({"id": f"{doc_id}/vocabulary", "kind": "doc", "paper_id": doc_id, "data": vocabulary(entries)})
        if meta.get("synthesis"):
            records.append({"id": f"{doc_id}/synthesis", "kind": "doc", "paper_id": doc_id, "data": synthesis(meta["synthesis"])})
        pdf = folder / "paper.pdf"
        if pdf.exists():
            files.append({"path": f"{doc_id}/paper.pdf", "type": "application/pdf", "data": base64.b64encode(pdf.read_bytes()).decode()})
        print(f"  {meta.get('title', doc_id)[:70]}")

    bundle = {
        "format": "hermione-backup",
        "version": 1,
        "exported_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "records": records,
        "files": files,
    }
    output.write_text(json.dumps(bundle, ensure_ascii=False), encoding="utf-8")
    print(f"{len(documents)} articles exportés dans {output}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Exporte la bibliothèque de la version locale vers la version web d'Hermione.")
    parser.add_argument("--data", default="data", help="dossier data de l'ancienne version")
    parser.add_argument("--output", default="hermione-sauvegarde.json", help="fichier de sauvegarde à créer")
    args = parser.parse_args()
    export(Path(args.data), Path(args.output))


if __name__ == "__main__":
    main()
