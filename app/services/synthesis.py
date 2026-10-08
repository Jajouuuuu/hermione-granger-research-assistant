from datetime import datetime

from pydantic import BaseModel, Field

from .. import prompts
from ..core import anytype, gemini, settings, store
from ..storage import now_iso
from .anytype import AnytypeError, fold
from . import vocabulary
from .documents import ensure_metadata


class KeyConcept(BaseModel):
    term: str
    definition: str


class Synthesis(BaseModel):
    title_fr: str = ""
    tags: list[str] = Field(default_factory=list)
    tldr: str = ""
    research_question: str = ""
    material: str = ""
    methods: list[str] = Field(default_factory=list)
    results: list[str] = Field(default_factory=list)
    limits: list[str] = Field(default_factory=list)
    thesis_relevance: str = ""
    key_concepts: list[KeyConcept] = Field(default_factory=list)
    to_read: list[str] = Field(default_factory=list)


TAG_KEYS = ("info", "paleo")


async def get_synthesis(doc_id: str, refresh: bool = False) -> dict:
    meta = store.get_meta(doc_id)
    if meta.get("synthesis") and not refresh:
        return meta["synthesis"]
    prompt = prompts.SYNTHESIS_PROMPT.format(thesis=prompts.thesis_line(settings.thesis_topic))
    result = await gemini.json(prompt, Synthesis, doc_id=doc_id, temperature=0.3)
    data = result.model_dump()
    data["tags"] = [t for t in dict.fromkeys(fold(t) for t in data["tags"]) if t in TAG_KEYS] or ["paleo"]
    store.update_meta(doc_id, synthesis=data)
    return data


def _bullets(items: list[str]) -> str:
    return "\n".join(f"- {item}" for item in items if item.strip())


def _vocabulary_lines(vocabulary: list[dict]) -> str:
    lines = []
    for entry in sorted(vocabulary, key=lambda v: v["headword"].lower()):
        french = f" ({entry['translation']})" if entry.get("translation") else ""
        lines.append(f"- **{entry['headword']}**{french} : {entry['definition']}")
    return "\n".join(lines)


def render_markdown(meta: dict, synthesis: dict, vocabulary: list[dict] | None = None) -> str:
    info = meta.get("metadata") or {}
    authors = ", ".join(info.get("authors") or [])
    year = info.get("year") or ""
    journal = info.get("journal") or ""
    doi = meta.get("doi") or info.get("doi") or ""

    reference = " ".join(
        part
        for part in (
            f"{authors} ({year})." if authors else "",
            f"{meta.get('title', '')}.",
            f"*{journal}*." if journal else "",
            f"https://doi.org/{doi}" if doi else "",
        )
        if part
    )

    sections = [f"> {reference}"]
    if synthesis.get("title_fr"):
        sections.append(f"**Titre en français** : {synthesis['title_fr']}")
    sections.append(f"## En bref\n{synthesis['tldr']}")
    sections.append(f"## Question de recherche\n{synthesis['research_question']}")
    if synthesis.get("material"):
        sections.append(f"## Matériel\n{synthesis['material']}")
    if synthesis.get("methods"):
        sections.append(f"## Méthodes\n{_bullets(synthesis['methods'])}")
    if synthesis.get("results"):
        sections.append(f"## Résultats principaux\n{_bullets(synthesis['results'])}")
    if synthesis.get("limits"):
        sections.append(f"## Limites\n{_bullets(synthesis['limits'])}")
    if synthesis.get("thesis_relevance"):
        sections.append(f"## Intérêt pour ma thèse\n{synthesis['thesis_relevance']}")
    if synthesis.get("key_concepts"):
        concepts = "\n".join(f"- **{c['term']}** : {c['definition']}" for c in synthesis["key_concepts"])
        sections.append(f"## Notions clés\n{concepts}")
    if vocabulary:
        sections.append(f"## Vocabulaire\n{_vocabulary_lines(vocabulary)}")
    if synthesis.get("to_read"):
        sections.append(f"## À lire ensuite\n{_bullets(synthesis['to_read'])}")

    passed = meta.get("quiz_passed")
    if passed:
        date = datetime.fromisoformat(passed["at"]).strftime("%d/%m/%Y")
        sections.append(f"---\nTest de compréhension validé le {date} avec {passed['score']}/{passed['total']}.")
    return "\n\n".join(sections)


async def _tag_ids(space_id: str, wanted: list[str]) -> tuple[str, list[str]]:
    properties = await anytype.properties(space_id)
    key = settings.anytype_tag_property
    prop = next((p for p in properties if p.get("key") == key), None)
    if prop is None:
        prop = next((p for p in properties if fold(p.get("name", "")) == fold(key)), None)
    if prop is None:
        raise AnytypeError(f"Propriété « {key} » introuvable dans l'espace Anytype. Vérifie ANYTYPE_TAG_PROPERTY.")

    names = {"info": settings.anytype_tag_info, "paleo": settings.anytype_tag_paleo}
    colors = {"info": settings.anytype_tag_info_color, "paleo": settings.anytype_tag_paleo_color}
    existing = {fold(t["name"]): t for t in await anytype.tags(space_id, prop["id"])}

    ids = []
    for tag in wanted:
        found = existing.get(fold(names[tag]))
        if found is None:
            found = await anytype.create_tag(space_id, prop["id"], names[tag], colors[tag])
        ids.append(found["id"])
    return prop["key"], ids


async def _extra_properties(space_id: str, meta: dict) -> list[dict]:
    info = meta.get("metadata") or {}
    wanted = {
        settings.anytype_prop_authors: ", ".join(info.get("authors") or []),
        settings.anytype_prop_year: info.get("year") or "",
        settings.anytype_prop_journal: info.get("journal") or "",
        settings.anytype_prop_doi: meta.get("doi") or info.get("doi") or "",
    }
    wanted = {k: v for k, v in wanted.items() if k and v}
    if not wanted:
        return []

    formats = {p["key"]: p.get("format") for p in await anytype.properties(space_id)}
    values = []
    for key, value in wanted.items():
        fmt = formats.get(key)
        if fmt == "text":
            values.append({"key": key, "text": str(value)})
        elif fmt == "number" and str(value).isdigit():
            values.append({"key": key, "number": int(value)})
        elif fmt == "url":
            url = str(value)
            values.append({"key": key, "url": url if url.startswith("http") else f"https://doi.org/{url}"})
        elif fmt == "date" and str(value).isdigit():
            values.append({"key": key, "date": f"{value}-01-01T00:00:00Z"})
    return values


async def export_to_anytype(doc_id: str, force: bool = False) -> dict:
    if not settings.anytype_configured:
        raise AnytypeError("Anytype n'est pas configuré. Lance setup_anytype pour le connecter.")

    meta = store.get_meta(doc_id)
    if meta.get("anytype") and not force:
        return meta["anytype"]

    meta = await ensure_metadata(doc_id)
    synthesis = await get_synthesis(doc_id)
    space_id = settings.anytype_space_id

    tag_key, tag_ids = await _tag_ids(space_id, synthesis["tags"])
    properties = [{"key": tag_key, "multi_select": tag_ids}] + await _extra_properties(space_id, meta)

    created = await anytype.create_object(
        space_id,
        {
            "name": meta.get("title") or meta["filename"],
            "icon": {"format": "emoji", "emoji": "📄"},
            "type_key": settings.anytype_type_key,
            "body": render_markdown(meta, synthesis, vocabulary.entries(doc_id)),
            "properties": properties,
        },
    )
    if settings.anytype_list_id:
        await anytype.add_to_list(space_id, settings.anytype_list_id, [created["id"]])

    record = {"object_id": created["id"], "tags": synthesis["tags"], "created_at": now_iso()}
    store.update_meta(doc_id, anytype=record)
    return record
