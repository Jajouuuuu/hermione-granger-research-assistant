from fastapi import APIRouter, BackgroundTasks, HTTPException, UploadFile
from fastapi.responses import FileResponse

from ..core import store
from ..services import categories, documents, vocabulary
from ..services.translation import cached_translations

router = APIRouter(prefix="/api/documents", tags=["documents"])

MAX_SIZE = 60 * 1024 * 1024


@router.get("")
def list_documents():
    return store.list()


@router.post("")
async def upload(file: UploadFile, background: BackgroundTasks):
    if not (file.filename or "").lower().endswith(".pdf"):
        raise HTTPException(400, "Seuls les fichiers PDF sont acceptés.")
    data = await file.read()
    if not data.startswith(b"%PDF"):
        raise HTTPException(400, "Ce fichier n'est pas un PDF valide.")
    if len(data) > MAX_SIZE:
        raise HTTPException(400, "PDF trop volumineux (60 Mo maximum).")
    try:
        meta, created = documents.import_pdf(data, file.filename)
    except Exception as exc:
        raise HTTPException(400, f"Impossible de lire ce PDF : {exc}") from exc
    if created:
        background.add_task(categories.classify_quietly, meta["id"])
    elif not meta.get("metadata"):
        background.add_task(documents.ensure_metadata_quietly, meta["id"])
    return {**meta, "created": created}


@router.get("/{doc_id}")
def get_document(doc_id: str):
    return {
        "meta": store.get_meta(doc_id),
        "layout": documents.get_layout(doc_id),
        "translations": cached_translations(doc_id),
        "vocabulary": vocabulary.entries(doc_id),
    }


@router.get("/{doc_id}/pdf")
def get_pdf(doc_id: str):
    return FileResponse(store.pdf_path(doc_id), media_type="application/pdf")


@router.post("/{doc_id}/metadata")
async def refresh_metadata(doc_id: str):
    return await documents.ensure_metadata(doc_id)


@router.delete("/{doc_id}", status_code=204)
def delete_document(doc_id: str):
    store.delete(doc_id)
