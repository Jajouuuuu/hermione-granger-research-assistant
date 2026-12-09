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


PART_SIZE = 40 * 1024 * 1024


def document_records(folder: Path) -> tuple[list[dict], list[Path], dict]:
    meta = read(folder / "meta.json")
    doc_id = meta["id"]
    records = [{"id": doc_id, "kind": "paper", "paper_id": None, "data": paper_record(meta)}]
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
    return records, [pdf] if pdf.exists() else [], meta


def write_part(path: Path, records: list[dict], pdfs: list[tuple[str, Path]]) -> None:
    bundle = {
        "format": "hermione-backup",
        "version": 1,
        "exported_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "records": records,
        "files": [{"path": name, "type": "application/pdf", "data": base64.b64encode(pdf.read_bytes()).decode()} for name, pdf in pdfs],
    }
    with path.open("w", encoding="utf-8") as handle:
        json.dump(bundle, handle, ensure_ascii=False)


def export(data_dir: Path, output: Path) -> None:
    output.parent.mkdir(parents=True, exist_ok=True)
    stem = output.with_suffix("")
    parts: list[tuple[list[dict], list[tuple[str, Path]]]] = [([], [])]
    size = 0
    categories = read(data_dir / "categories.json")
    if categories:
        parts[0][0].append({"id": "categories", "kind": "categories", "paper_id": None, "data": categories})

    documents = sorted((data_dir / "documents").glob("*/meta.json"))
    for meta_path in documents:
        records, pdf_paths, meta = document_records(meta_path.parent)
        weight = sum(p.stat().st_size for p in pdf_paths)
        if size and size + weight > PART_SIZE:
            parts.append(([], []))
            size = 0
        parts[-1][0].extend(records)
        parts[-1][1].extend((f"{meta['id']}/paper.pdf", p) for p in pdf_paths)
        size += weight
        print(f"  {meta.get('title', meta['id'])[:70]}")

    written = []
    for index, (records, pdfs) in enumerate(parts, start=1):
        path = Path(f"{stem}-{index}.json")
        write_part(path, records, pdfs)
        written.append(path)
    print(f"{len(documents)} articles exportés en {len(written)} fichier(s) :")
    for path in written:
        print(f"  {path}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Exporte la bibliothèque de la version locale vers la version web d'Hermione.")
    parser.add_argument("--data", default="data", help="dossier data de l'ancienne version")
    parser.add_argument("--output", default="hermione-sauvegarde.json", help="fichier de sauvegarde à créer")
    args = parser.parse_args()
    export(Path(args.data), Path(args.output))


if __name__ == "__main__":
    main()
