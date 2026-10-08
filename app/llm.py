import asyncio
import io
import json
from datetime import datetime, timedelta, timezone
from typing import AsyncIterator, TypeVar

from google import genai
from google.genai import errors, types
from pydantic import BaseModel

from .config import Settings
from .storage import DocumentStore

T = TypeVar("T", bound=BaseModel)

FILE_TTL_MARGIN = timedelta(hours=2)


class LLMError(Exception):
    pass


def _explain(exc: errors.APIError) -> str:
    code = getattr(exc, "code", None)
    if code == 429:
        return "Limite de requêtes Gemini atteinte. Attends une minute puis réessaie."
    if code in (401, 403):
        return "Clé Gemini refusée. Vérifie GEMINI_API_KEY dans le fichier .env."
    if code == 404:
        return "Modèle Gemini introuvable. Vérifie GEMINI_MODEL dans le fichier .env."
    if code and code >= 500:
        return "Gemini est indisponible pour le moment. Réessaie dans quelques instants."
    return f"Erreur Gemini ({code}) : {getattr(exc, 'message', exc)}"


class Gemini:
    def __init__(self, settings: Settings, store: DocumentStore):
        self.settings = settings
        self.store = store
        self._client: genai.Client | None = None
        self._upload_locks: dict[str, asyncio.Lock] = {}

    @property
    def available(self) -> bool:
        return bool(self.settings.gemini_api_key)

    @property
    def client(self) -> genai.Client:
        if not self.available:
            raise LLMError("Ajoute ta clé GEMINI_API_KEY dans le fichier .env puis relance l'application.")
        if self._client is None:
            self._client = genai.Client(api_key=self.settings.gemini_api_key)
        return self._client

    async def pdf_part(self, doc_id: str, force: bool = False) -> types.Part:
        lock = self._upload_locks.setdefault(doc_id, asyncio.Lock())
        async with lock:
            meta = self.store.get_meta(doc_id)
            cached = meta.get("gemini_file")
            if cached and not force:
                expires = datetime.fromisoformat(cached["expires_at"])
                if expires - FILE_TTL_MARGIN > datetime.now(timezone.utc):
                    return types.Part.from_uri(file_uri=cached["uri"], mime_type="application/pdf")

            data = self.store.pdf_path(doc_id).read_bytes()
            try:
                uploaded = await self.client.aio.files.upload(
                    file=io.BytesIO(data),
                    config=types.UploadFileConfig(mime_type="application/pdf", display_name=doc_id),
                )
                while uploaded.state == types.FileState.PROCESSING:
                    await asyncio.sleep(1.5)
                    uploaded = await self.client.aio.files.get(name=uploaded.name)
            except errors.APIError as exc:
                raise LLMError(_explain(exc)) from exc
            if uploaded.state == types.FileState.FAILED:
                raise LLMError("Gemini n'a pas réussi à lire ce PDF.")

            expires_at = uploaded.expiration_time or datetime.now(timezone.utc) + timedelta(hours=47)
            self.store.update_meta(
                doc_id,
                gemini_file={"name": uploaded.name, "uri": uploaded.uri, "expires_at": expires_at.isoformat()},
            )
            return types.Part.from_uri(file_uri=uploaded.uri, mime_type="application/pdf")

    async def _call(self, fn, doc_id: str | None):
        try:
            return await fn(await self.pdf_part(doc_id) if doc_id else None)
        except errors.ClientError as exc:
            if doc_id and exc.code in (400, 403, 404) and "file" in str(exc).lower():
                try:
                    return await fn(await self.pdf_part(doc_id, force=True))
                except errors.APIError as retry_exc:
                    raise LLMError(_explain(retry_exc)) from retry_exc
            raise LLMError(_explain(exc)) from exc
        except errors.APIError as exc:
            raise LLMError(_explain(exc)) from exc

    @staticmethod
    def _contents(pdf: types.Part | None, prompt: str | list) -> list:
        parts = [pdf] if pdf else []
        if isinstance(prompt, str):
            parts.append(types.Part.from_text(text=prompt))
            return [types.Content(role="user", parts=parts)]
        if parts:
            first = prompt[0]
            return [types.Content(role=first.role, parts=parts + list(first.parts))] + prompt[1:]
        return prompt

    async def json(
        self,
        prompt: str,
        schema: type[T],
        *,
        doc_id: str | None = None,
        system: str | None = None,
        fast: bool = False,
        temperature: float = 0.3,
    ) -> T:
        model = self.settings.gemini_fast_model if fast else self.settings.gemini_model
        config = types.GenerateContentConfig(
            system_instruction=system,
            temperature=temperature,
            response_mime_type="application/json",
            response_schema=schema,
        )

        async def run(pdf):
            return await self.client.aio.models.generate_content(
                model=model, contents=self._contents(pdf, prompt), config=config
            )

        response = await self._call(run, doc_id)
        if isinstance(response.parsed, schema):
            return response.parsed
        try:
            return schema.model_validate(json.loads(response.text or ""))
        except Exception as exc:
            raise LLMError("Réponse de Gemini illisible, réessaie.") from exc

    async def stream(
        self,
        contents: list[types.Content],
        *,
        doc_id: str | None = None,
        system: str | None = None,
        temperature: float = 0.4,
    ) -> AsyncIterator[str]:
        config = types.GenerateContentConfig(system_instruction=system, temperature=temperature)

        async def run(pdf):
            return await self.client.aio.models.generate_content_stream(
                model=self.settings.gemini_model, contents=self._contents(pdf, contents), config=config
            )

        iterator = await self._call(run, doc_id)
        try:
            async for chunk in iterator:
                if chunk.text:
                    yield chunk.text
        except errors.APIError as exc:
            raise LLMError(_explain(exc)) from exc
