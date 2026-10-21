import json
import logging
import re
from typing import AsyncIterator

import httpx

from ..storage import DocumentStore
from .base import Message, ProviderUnavailable, T

log = logging.getLogger(__name__)


class RequestRejected(ProviderUnavailable):
    pass

DOCUMENT_INTRO = "Texte de l'article (extrait du PDF, les marqueurs === Page N === indiquent les pages) :"
JSON_INSTRUCTION = """

Réponds uniquement avec un objet JSON valide, sans texte avant ni après et sans bloc de code.
Respecte exactement cette structure (mêmes clés, mêmes types), en remplaçant les valeurs d'exemple par ton contenu :
{example}"""
JSON_RETRY = "Ta réponse précédente n'était pas un JSON valide ({error}). Renvoie uniquement l'objet JSON demandé, avec exactement les clés indiquées."


def example_from_schema(schema: dict) -> object:
    defs = schema.get("$defs", {})

    def build(node: dict) -> object:
        if "$ref" in node:
            return build(defs[node["$ref"].split("/")[-1]])
        if "anyOf" in node:
            return build(next((n for n in node["anyOf"] if n.get("type") != "null"), node["anyOf"][0]))
        kind = node.get("type")
        if kind == "object":
            return {key: build(value) for key, value in node.get("properties", {}).items()}
        if kind == "array":
            return [build(node.get("items", {}))]
        if kind == "integer":
            return 0
        if kind == "number":
            return 0.0
        if kind == "boolean":
            return False
        return "..."

    return build(schema)


def inline_schema(schema: dict) -> dict:
    defs = schema.get("$defs", {})

    def walk(node):
        if isinstance(node, list):
            return [walk(item) for item in node]
        if not isinstance(node, dict):
            return node
        if "$ref" in node:
            return walk(defs[node["$ref"].split("/")[-1]])
        result = {}
        for key, value in node.items():
            if key in ("$defs", "title", "default"):
                continue
            result[key] = {name: walk(prop) for name, prop in value.items()} if key == "properties" else walk(value)
        return result

    return walk(schema)


def parse_json(content: str, schema: type[T]) -> T:
    text = re.sub(r"^```(?:json)?|```$", "", (content or "").strip(), flags=re.MULTILINE).strip()
    starts = [i for i in (text.find("{"), text.find("[")) if i >= 0]
    if not starts:
        raise ValueError("aucun JSON dans la réponse")
    data, _ = json.JSONDecoder().raw_decode(text[min(starts):])

    candidates = [data]
    if isinstance(data, dict) and len(data) == 1:
        candidates.append(next(iter(data.values())))
    list_fields = [name for name, field in schema.model_fields.items() if getattr(field.annotation, "__origin__", None) is list]
    if isinstance(data, list) and len(list_fields) == 1:
        candidates.append({list_fields[0]: data})

    error = None
    for candidate in candidates:
        try:
            return schema.model_validate(candidate)
        except Exception as exc:
            error = exc
    raise ValueError(str(error).splitlines()[0] if error else "structure inattendue")


def document_text(store: DocumentStore, doc_id: str) -> str:
    layout = store.read_json(doc_id, "layout.json") or {"paragraphs": []}
    lines, page = [], 0
    for paragraph in layout["paragraphs"]:
        if paragraph["page"] != page:
            page = paragraph["page"]
            lines.append(f"\n=== Page {page} ===")
        lines.append(paragraph["text"])
    return "\n".join(lines).strip()


class OpenAICompatProvider:
    def __init__(
        self,
        name: str,
        label: str,
        base_url: str,
        api_key: str,
        model: str,
        fast_model: str,
        max_chars: int,
        system_role: str,
        store: DocumentStore,
        json_schema_format: bool = False,
        model_routing: list[str] | None = None,
    ):
        self.name = name
        self.label = label
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key
        self.model = model
        self.fast_model = fast_model or model
        self.max_chars = max_chars
        self.system_role = system_role
        self.store = store
        self.json_schema_format = json_schema_format
        self.model_routing = model_routing or []

    @property
    def available(self) -> bool:
        return bool(self.api_key and self.model)

    def _messages(self, messages: list[Message], doc_id: str | None, system: str | None) -> list[dict]:
        payload = [{"role": self.system_role, "content": system}] if system else []
        for index, message in enumerate(messages):
            text = message.text
            if index == 0 and doc_id:
                text = f"{DOCUMENT_INTRO}\n\n{document_text(self.store, doc_id)}\n\n---\n\n{text}"
            payload.append({"role": message.role, "content": text})
        size = sum(len(m["content"]) for m in payload)
        if size > self.max_chars:
            raise ProviderUnavailable("article trop long pour la limite gratuite de ce modèle")
        return payload

    def _headers(self) -> dict:
        return {"Authorization": f"Bearer {self.api_key}", "Content-Type": "application/json"}

    @staticmethod
    def _check(response: httpx.Response) -> None:
        if response.status_code == 429:
            retry = response.headers.get("retry-after", "")
            raise ProviderUnavailable("limite de requêtes atteinte", retry_after=float(retry) if retry.isdigit() else 60)
        if response.status_code in (401, 403):
            raise ProviderUnavailable("clé API refusée")
        if response.status_code == 402:
            raise ProviderUnavailable("crédits épuisés pour ce modèle")
        if response.status_code >= 500:
            raise ProviderUnavailable("service saturé ou indisponible", retry_after=30)
        if response.status_code >= 400:
            raise RequestRejected(f"requête refusée ({response.status_code}) : {response.text[:200]}")

    def _body(self, model: str, messages: list[dict], **extra) -> dict:
        body = {"model": model, "messages": messages, **extra}
        if self.model_routing:
            body["models"] = list(dict.fromkeys([model, *self.model_routing]))
        return body

    async def _post(self, body: dict) -> str:
        try:
            async with httpx.AsyncClient(timeout=180) as client:
                response = await client.post(f"{self.base_url}/chat/completions", json=body, headers=self._headers())
        except httpx.HTTPError as exc:
            raise ProviderUnavailable(f"connexion impossible ({exc.__class__.__name__})") from exc
        self._check(response)
        try:
            content = response.json()["choices"][0]["message"]["content"]
        except (ValueError, KeyError, IndexError, TypeError) as exc:
            raise ProviderUnavailable("réponse inattendue du service") from exc
        if isinstance(content, list):
            content = "".join(part.get("text", "") for part in content if isinstance(part, dict))
        return content or ""

    async def json(self, prompt: str, schema: type[T], *, doc_id, system, fast, temperature) -> T:
        example = json.dumps(example_from_schema(schema.model_json_schema()), ensure_ascii=False, indent=1)
        messages = self._messages([Message("user", prompt + JSON_INSTRUCTION.format(example=example))], doc_id, system)
        response_format = {"type": "json_object"}
        if self.json_schema_format:
            response_format["schema"] = inline_schema(schema.model_json_schema())

        models = [self.fast_model, self.model] if fast and self.fast_model != self.model else [self.model, self.model]
        error = "réponse vide"
        for attempt, model in enumerate(models):
            conversation = list(messages)
            if attempt:
                conversation.append({"role": "user", "content": JSON_RETRY.format(error=error)})
            try:
                content = await self._post(self._body(model, conversation, temperature=temperature, response_format=response_format))
            except RequestRejected:
                if "schema" not in response_format:
                    raise
                log.warning("%s refuse le schéma JSON, passage en JSON simple", self.label)
                self.json_schema_format = False
                response_format = {"type": "json_object"}
                content = await self._post(self._body(model, conversation, temperature=temperature, response_format=response_format))
            try:
                return parse_json(content, schema)
            except Exception as exc:
                error = str(exc)[:200]
                log.warning("%s (%s) : JSON illisible (%s) : %s", self.label, model, error, content[:300].replace("\n", " "))
        raise ProviderUnavailable(f"réponse JSON illisible ({error})")

    async def stream(self, messages: list[Message], *, doc_id, system, temperature) -> AsyncIterator[str]:
        body = self._body(self.model, self._messages(messages, doc_id, system), temperature=temperature, stream=True)
        try:
            async with httpx.AsyncClient(timeout=180) as client:
                async with client.stream("POST", f"{self.base_url}/chat/completions", json=body, headers=self._headers()) as response:
                    if response.status_code >= 400:
                        await response.aread()
                        self._check(response)
                    async for line in response.aiter_lines():
                        if not line.startswith("data:"):
                            continue
                        data = line[5:].strip()
                        if data == "[DONE]":
                            break
                        try:
                            delta = json.loads(data)["choices"][0]["delta"].get("content")
                        except (ValueError, KeyError, IndexError):
                            continue
                        if delta:
                            yield delta
        except httpx.HTTPError as exc:
            raise ProviderUnavailable(f"connexion impossible ({exc.__class__.__name__})") from exc
