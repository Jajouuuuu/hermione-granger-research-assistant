import asyncio

from pydantic import BaseModel

from .. import prompts
from ..core import gemini, store
from .documents import get_layout

CACHE = "translations.json"
BATCH_CHARS = 6000
BATCH_SIZE = 12
CONCURRENCY = 3


class TranslatedParagraph(BaseModel):
    id: str
    fr: str


class TranslationBatch(BaseModel):
    items: list[TranslatedParagraph]


def cached_translations(doc_id: str) -> dict[str, str]:
    return store.read_json(doc_id, CACHE, {})


def _batches(paragraphs: list[dict]) -> list[list[dict]]:
    batches, current, size = [], [], 0
    for paragraph in paragraphs:
        length = len(paragraph["text"])
        if current and (size + length > BATCH_CHARS or len(current) >= BATCH_SIZE):
            batches.append(current)
            current, size = [], 0
        current.append(paragraph)
        size += length
    if current:
        batches.append(current)
    return batches


async def _translate_batch(title: str, batch: list[dict]) -> dict[str, str]:
    listing = "\n\n".join(f"[{p['id']}]\n{p['text']}" for p in batch)
    result = await gemini.json(
        prompts.TRANSLATION_PROMPT.format(title=title, paragraphs=listing),
        TranslationBatch,
        system=prompts.TRANSLATION_SYSTEM,
        fast=True,
        temperature=0.2,
    )
    wanted = {p["id"] for p in batch}
    return {item.id: item.fr.strip() for item in result.items if item.id in wanted and item.fr.strip()}


async def translate(doc_id: str, ids: list[str]) -> dict[str, str]:
    layout = get_layout(doc_id)
    by_id = {p["id"]: p for p in layout["paragraphs"]}
    cache = cached_translations(doc_id)
    missing = [by_id[i] for i in dict.fromkeys(ids) if i in by_id and i not in cache]

    if missing:
        title = store.get_meta(doc_id).get("title", "")
        semaphore = asyncio.Semaphore(CONCURRENCY)

        async def run(batch):
            async with semaphore:
                return await _translate_batch(title, batch)

        results = await asyncio.gather(*(run(b) for b in _batches(missing)))
        fresh = {k: v for r in results for k, v in r.items()}
        cache = store.update_json(doc_id, CACHE, lambda current: {**current, **fresh}, default={})

    return {i: cache[i] for i in ids if i in cache}
