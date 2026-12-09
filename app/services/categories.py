import asyncio
import logging
import re
import unicodedata

from pydantic import BaseModel

from .. import prompts
from ..core import llm, store
from ..llm import LLMError
from .documents import ensure_metadata, get_layout

log = logging.getLogger(__name__)

CATEGORIES = "categories.json"
DEFAULTS = [
    "Segmentation",
    "Reconstruction virtuelle",
    "Symétrisation",
    "Paléoanthropologie",
    "Paléoanthropologie virtuelle",
    "Morphométrie géométrique",
    "Recalage et nuages de points",
    "Complétion de formes",
    "Rétrodéformation",
    "Intelligence artificielle",
]
UNCLASSIFIED = "Autre"
_background = asyncio.Semaphore(2)


class CategoryError(Exception):
    pass


class Classification(BaseModel):
    category: str


def slugify(name: str) -> str:
    text = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", text).strip("-") or "categorie"


def _seed(current):
    if current is not None:
        return current
    return [{"id": slugify(name), "name": name} for name in DEFAULTS]


def all_categories() -> list[dict]:
    categories = store.read_shared(CATEGORIES)
    if categories is None:
        categories = store.update_shared(CATEGORIES, _seed)
    return categories


def _find(categories: list[dict], category_id: str) -> dict:
    found = next((c for c in categories if c["id"] == category_id), None)
    if found is None:
        raise CategoryError("Catégorie introuvable.")
    return found


def create(name: str) -> dict:
    name = name.strip()
    if not name:
        raise CategoryError("Donne un nom à la catégorie.")

    def add(current):
        current = _seed(current)
        if any(c["name"].lower() == name.lower() for c in current):
            raise CategoryError("Cette catégorie existe déjà.")
        base, ids = slugify(name), {c["id"] for c in current}
        new_id, n = base, 2
        while new_id in ids:
            new_id, n = f"{base}-{n}", n + 1
        return current + [{"id": new_id, "name": name}]

    return store.update_shared(CATEGORIES, add)[-1]


def rename(category_id: str, name: str) -> dict:
    name = name.strip()
    if not name:
        raise CategoryError("Donne un nom à la catégorie.")

    def apply(current):
        current = _seed(current)
        _find(current, category_id)["name"] = name
        return current

    return _find(store.update_shared(CATEGORIES, apply), category_id)


def delete(category_id: str) -> None:
    store.update_shared(CATEGORIES, lambda current: [c for c in _seed(current) if c["id"] != category_id])
    for meta in store.list():
        if meta.get("category") == category_id:
            store.update_meta(meta["id"], category=None)


def assign(doc_id: str, category_id: str | None) -> dict:
    if category_id is not None:
        _find(all_categories(), category_id)
    return store.update_meta(doc_id, category=category_id, category_auto=False)


async def classify(doc_id: str, force: bool = False) -> dict:
    meta = store.get_meta(doc_id)
    if meta.get("category") and not force:
        return meta
    try:
        meta = await ensure_metadata(doc_id)
    except LLMError:
        pass

    categories = all_categories()
    info = meta.get("metadata") or {}
    excerpt = " ".join(p["text"] for p in get_layout(doc_id)["paragraphs"] if p["kind"] == "body")[:2500]
    result = await llm.json(
        prompts.CLASSIFY_PROMPT.format(
            categories="\n".join(f"- {c['name']}" for c in categories),
            other=UNCLASSIFIED,
            title=meta.get("title", ""),
            journal=info.get("journal", ""),
            abstract=info.get("abstract_fr", ""),
            excerpt=excerpt,
        ),
        Classification,
        fast=True,
        temperature=0,
    )
    wanted = result.category.strip().lower()
    match = next((c for c in categories if c["name"].lower() == wanted), None)
    if match is None:
        match = next((c for c in categories if slugify(c["name"]) == slugify(result.category)), None)
    return store.update_meta(doc_id, category=match["id"] if match else None, category_auto=True)


async def classify_quietly(doc_id: str) -> None:
    async with _background:
        try:
            await classify(doc_id)
        except LLMError as exc:
            log.warning("Classement automatique impossible pour %s : %s", doc_id, exc)
        except Exception:
            log.exception("Préparation de %s interrompue", doc_id)


async def classify_unsorted() -> list[dict]:
    known = {c["id"] for c in all_categories()}
    updated = []
    for meta in store.list():
        if meta.get("category") in known:
            continue
        updated.append(await classify(meta["id"], force=True))
    return updated
