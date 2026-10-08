import asyncio
import logging

from pydantic import BaseModel, Field

from .. import prompts
from ..core import gemini, store
from ..llm import LLMError
from ..pdf_parser import extract_layout

log = logging.getLogger(__name__)

LAYOUT = "layout.json"


class Metadata(BaseModel):
    title: str = ""
    authors: list[str] = Field(default_factory=list)
    year: int = 0
    journal: str = ""
    doi: str = ""
    abstract_fr: str = ""


def get_layout(doc_id: str) -> dict:
    layout = store.read_json(doc_id, LAYOUT)
    if layout is None:
        layout = extract_layout(store.pdf_path(doc_id))
        store.write_json(doc_id, LAYOUT, layout)
    return layout


def import_pdf(data: bytes, filename: str) -> tuple[dict, bool]:
    meta, created = store.create(data, filename)
    if created:
        try:
            layout = get_layout(meta["id"])
        except Exception:
            store.delete(meta["id"])
            raise
        changes = {"pages": len(layout["pages"])}
        if layout["pdf_title"] and len(layout["pdf_title"]) > 15:
            changes["title"] = layout["pdf_title"]
        if layout["doi"]:
            changes["doi"] = layout["doi"]
        meta = store.update_meta(meta["id"], **changes)
    return meta, created


_metadata_tasks: dict[str, asyncio.Task] = {}


async def _extract_metadata(doc_id: str) -> dict:
    result = await gemini.json(prompts.METADATA_PROMPT, Metadata, doc_id=doc_id, fast=True, temperature=0)
    meta = store.get_meta(doc_id)
    changes = {"metadata": result.model_dump()}
    if result.title:
        changes["title"] = result.title
    if result.doi and not meta.get("doi"):
        changes["doi"] = result.doi
    return store.update_meta(doc_id, **changes)


async def ensure_metadata(doc_id: str) -> dict:
    meta = store.get_meta(doc_id)
    if meta.get("metadata"):
        return meta
    task = _metadata_tasks.get(doc_id)
    if task is None or task.done():
        task = asyncio.create_task(_extract_metadata(doc_id))
        _metadata_tasks[doc_id] = task
    return await task


async def ensure_metadata_quietly(doc_id: str) -> None:
    try:
        await ensure_metadata(doc_id)
    except LLMError as exc:
        log.warning("Métadonnées non extraites pour %s : %s", doc_id, exc)
