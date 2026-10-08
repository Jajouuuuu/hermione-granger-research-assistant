import re
import uuid

from pydantic import BaseModel, Field

from .. import prompts
from ..core import gemini, store
from ..pdf_parser import locate_term
from ..storage import now_iso
from .documents import get_layout
from .translation import translate

VOCABULARY = "vocabulary.json"
MAX_SELECTION = 120


class VocabularyError(Exception):
    pass


class GeneratedEntry(BaseModel):
    headword: str
    term_source: str
    term_fr: str
    translation: str = ""
    definition: str
    in_context: str = ""
    domain: str = "autre"
    related: list[str] = Field(default_factory=list)


def entries(doc_id: str) -> list[dict]:
    return store.read_json(doc_id, VOCABULARY, [])


def _find(haystack: str, needle: str) -> str:
    if not needle:
        return ""
    match = re.search(re.escape(needle.strip()), haystack, flags=re.IGNORECASE)
    return match.group(0) if match else ""


def _inside(box: list[float], container: list[float], margin: float = 0.01) -> bool:
    cx, cy = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
    return container[0] - margin <= cx <= container[2] + margin and container[1] - margin <= cy <= container[3] + margin


async def add(doc_id: str, text: str, paragraph_id: str, side: str) -> dict:
    selection = re.sub(r"\s+", " ", text.replace("-\n", "")).strip()
    if not selection:
        raise VocabularyError("Sélectionne un mot ou une expression.")
    if len(selection) > MAX_SELECTION:
        raise VocabularyError("Sélection trop longue : choisis un mot ou une courte expression.")

    layout = get_layout(doc_id)
    paragraph = next((p for p in layout["paragraphs"] if p["id"] == paragraph_id), None)
    if paragraph is None:
        raise VocabularyError("Paragraphe introuvable pour cette sélection.")

    translation = (await translate(doc_id, [paragraph_id])).get(paragraph_id, "")
    meta = store.get_meta(doc_id)
    result = await gemini.json(
        prompts.VOCABULARY_PROMPT.format(
            title=meta.get("title", ""),
            side="la traduction française" if side == "fr" else "le texte original",
            selection=selection,
            original=paragraph["text"],
            translation=translation or "(pas de traduction)",
        ),
        GeneratedEntry,
        system=prompts.VOCABULARY_SYSTEM,
        temperature=0.2,
    )

    term_source = _find(paragraph["text"], result.term_source) or (selection if side == "source" else result.term_source)
    term_fr = _find(translation, result.term_fr) or (selection if side == "fr" else result.term_fr)

    marks = locate_term(store.pdf_path(doc_id), term_source)
    for mark in marks:
        mark["primary"] = mark["page"] == paragraph["page"] and _inside(mark["box"], paragraph["box"])

    entry = {
        "id": uuid.uuid4().hex[:10],
        **result.model_dump(),
        "term_source": term_source.strip(),
        "term_fr": term_fr.strip(),
        "domain": result.domain if result.domain in ("info", "paleo") else "autre",
        "selection": selection,
        "side": side,
        "paragraph_id": paragraph_id,
        "page": paragraph["page"],
        "marks": marks,
        "created_at": now_iso(),
    }
    store.update_json(doc_id, VOCABULARY, lambda current: current + [entry], default=[])
    return {"entry": entry, "translation": translation}


def remove(doc_id: str, entry_id: str) -> None:
    store.update_json(doc_id, VOCABULARY, lambda current: [e for e in current if e["id"] != entry_id], default=[])
