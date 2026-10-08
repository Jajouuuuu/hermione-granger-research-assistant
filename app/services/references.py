import asyncio
import re
import unicodedata
from difflib import SequenceMatcher
from urllib.parse import quote, quote_plus

import httpx
from pydantic import BaseModel, Field

from .. import prompts
from ..core import gemini, settings, store
from ..pdf_parser import find_doi, references_text
from ..storage import now_iso
from .documents import get_layout

CACHE = "references.json"
CROSSREF = "https://api.crossref.org/works"
OPENALEX = "https://api.openalex.org/works"
UNPAYWALL = "https://api.unpaywall.org/v2"
CONCURRENCY = 6
MIN_SIMILARITY = 0.82


class Reference(BaseModel):
    marker: str = ""
    authors: str = ""
    first_author: str = ""
    year: str = ""
    title: str = ""
    venue: str = ""
    doi: str = ""
    url: str = ""


class ReferenceList(BaseModel):
    references: list[Reference] = Field(default_factory=list)


def _normalize(text: str) -> str:
    text = unicodedata.normalize("NFKD", text or "").encode("ascii", "ignore").decode()
    return " ".join(re.sub(r"[^a-z0-9 ]+", " ", text.lower()).split())


def _similar(a: str, b: str) -> float:
    return SequenceMatcher(None, _normalize(a), _normalize(b)).ratio()


def _clean_doi(doi: str) -> str:
    doi = (doi or "").strip()
    doi = re.sub(r"^(https?://(dx\.)?doi\.org/|doi:\s*)", "", doi, flags=re.IGNORECASE)
    return find_doi(doi)


async def _crossref(client: httpx.AsyncClient, ref: Reference) -> str:
    query = " ".join(x for x in (ref.title, ref.authors, ref.year, ref.venue) if x)
    params = {"query.bibliographic": query[:400], "rows": 3, "select": "DOI,title"}
    if settings.contact_email:
        params["mailto"] = settings.contact_email
    try:
        response = await client.get(CROSSREF, params=params)
        response.raise_for_status()
    except httpx.HTTPError:
        return ""
    for item in response.json().get("message", {}).get("items", []):
        title = (item.get("title") or [""])[0]
        if title and _similar(title, ref.title) >= MIN_SIMILARITY:
            return item.get("DOI", "")
    return ""


async def _openalex(client: httpx.AsyncClient, doi: str) -> dict:
    params = {}
    if settings.openalex_api_key:
        params["api_key"] = settings.openalex_api_key
    elif settings.contact_email:
        params["mailto"] = settings.contact_email
    try:
        response = await client.get(f"{OPENALEX}/https://doi.org/{quote(doi, safe='/')}", params=params)
        return response.json() if response.status_code == 200 else {}
    except (httpx.HTTPError, ValueError):
        return {}


async def _unpaywall_pdf(client: httpx.AsyncClient, doi: str) -> str:
    if not settings.contact_email:
        return ""
    try:
        response = await client.get(f"{UNPAYWALL}/{quote(doi, safe='/')}", params={"email": settings.contact_email})
        if response.status_code != 200:
            return ""
        location = response.json().get("best_oa_location") or {}
        return location.get("url_for_pdf") or location.get("url") or ""
    except (httpx.HTTPError, ValueError):
        return ""


async def _resolve(client: httpx.AsyncClient, semaphore: asyncio.Semaphore, index: int, ref: Reference) -> dict:
    async with semaphore:
        doi = _clean_doi(ref.doi) or find_doi(ref.url)
        if not doi and ref.title:
            doi = await _crossref(client, ref)
        work = await _openalex(client, doi) if doi else {}
        location = work.get("best_oa_location") or {}
        open_access = work.get("open_access") or {}
        pdf = location.get("pdf_url") or open_access.get("oa_url")
        if doi and not pdf:
            pdf = await _unpaywall_pdf(client, doi)

    links = []
    if doi:
        links.append({"kind": "doi", "label": "Page de l'éditeur", "url": f"https://doi.org/{doi}"})
    if pdf:
        links.append({"kind": "pdf", "label": "Version libre", "url": pdf})
    if ref.url and not find_doi(ref.url):
        links.append({"kind": "web", "label": "Lien cité", "url": ref.url})
    if ref.title:
        links.append(
            {"kind": "scholar", "label": "Google Scholar", "url": f"https://scholar.google.com/scholar?q={quote_plus(ref.title)}"}
        )

    return {
        "n": index + 1,
        **ref.model_dump(),
        "doi": doi,
        "cited_by": work.get("cited_by_count"),
        "open_access": bool(open_access.get("is_oa") or pdf),
        "links": links,
    }


async def _extract(doc_id: str) -> list[Reference]:
    text = references_text(get_layout(doc_id))
    if len(text) > 400:
        result = await gemini.json(prompts.REFERENCES_PROMPT.format(text=text), ReferenceList, fast=True, temperature=0)
    else:
        result = await gemini.json(prompts.REFERENCES_FROM_PDF, ReferenceList, doc_id=doc_id, fast=True, temperature=0)
    return [r for r in result.references if r.title or r.authors]


async def get_references(doc_id: str, refresh: bool = False) -> dict:
    cached = store.read_json(doc_id, CACHE)
    if cached and not refresh:
        return cached

    references = await _extract(doc_id)
    headers = {"User-Agent": f"hermione/1.0 (mailto:{settings.contact_email})" if settings.contact_email else "hermione/1.0"}
    semaphore = asyncio.Semaphore(CONCURRENCY)
    async with httpx.AsyncClient(timeout=15, headers=headers, follow_redirects=True) as client:
        resolved = await asyncio.gather(*(_resolve(client, semaphore, i, r) for i, r in enumerate(references)))

    data = {"generated_at": now_iso(), "references": resolved}
    store.write_json(doc_id, CACHE, data)
    return data
