import asyncio
import io
import json
from datetime import datetime, timedelta, timezone
from typing import AsyncIterator

import httpx
from google import genai
from google.genai import errors, types

from ..config import Settings
from ..storage import DocumentStore
from .base import Message, ProviderUnavailable, T

FILE_TTL_MARGIN = timedelta(hours=2)


def _unavailable(exc: errors.APIError) -> ProviderUnavailable:
    code = getattr(exc, "code", None)
    if code == 429:
        return ProviderUnavailable("quota ou limite de requêtes atteint", retry_after=60)
    if code in (401, 403):
        return ProviderUnavailable("clé refusée, vérifie GEMINI_API_KEY")
    if code == 404:
        return ProviderUnavailable("modèle introuvable, vérifie GEMINI_MODEL")
    if code and code >= 500:
        return ProviderUnavailable("service saturé ou indisponible", retry_after=30)
    return ProviderUnavailable(f"erreur {code} : {getattr(exc, 'message', exc)}")


class GeminiProvider:
    name = "gemini"
    label = "Gemini"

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
        if self._client is None:
            self._client = genai.Client(api_key=self.settings.gemini_api_key)
        return self._client

    async def _pdf_part(self, doc_id: str, force: bool = False) -> types.Part:
        lock = self._upload_locks.setdefault(doc_id, asyncio.Lock())
        async with lock:
            cached = self.store.get_meta(doc_id).get("gemini_file")
            if cached and not force:
                expires = datetime.fromisoformat(cached["expires_at"])
                if expires - FILE_TTL_MARGIN > datetime.now(timezone.utc):
                    return types.Part.from_uri(file_uri=cached["uri"], mime_type="application/pdf")

            data = self.store.pdf_path(doc_id).read_bytes()
            uploaded = await self.client.aio.files.upload(
                file=io.BytesIO(data),
                config=types.UploadFileConfig(mime_type="application/pdf", display_name=doc_id),
            )
            while uploaded.state == types.FileState.PROCESSING:
                await asyncio.sleep(1.5)
                uploaded = await self.client.aio.files.get(name=uploaded.name)
            if uploaded.state == types.FileState.FAILED:
                raise ProviderUnavailable("lecture du PDF impossible")

            expires_at = uploaded.expiration_time or datetime.now(timezone.utc) + timedelta(hours=47)
            self.store.update_meta(
                doc_id,
                gemini_file={"name": uploaded.name, "uri": uploaded.uri, "expires_at": expires_at.isoformat()},
            )
            return types.Part.from_uri(file_uri=uploaded.uri, mime_type="application/pdf")

    async def _call(self, fn, doc_id: str | None):
        try:
            try:
                return await fn(await self._pdf_part(doc_id) if doc_id else None)
            except errors.ClientError as exc:
                if doc_id and exc.code in (400, 403, 404) and "file" in str(exc).lower():
                    return await fn(await self._pdf_part(doc_id, force=True))
                raise
        except errors.APIError as exc:
            raise _unavailable(exc) from exc
        except (httpx.HTTPError, OSError) as exc:
            raise ProviderUnavailable(f"connexion impossible ({exc.__class__.__name__})") from exc

    @staticmethod
    def _contents(pdf: types.Part | None, messages: list[Message]) -> list[types.Content]:
        contents = []
        for index, message in enumerate(messages):
            parts = [types.Part.from_text(text=message.text)]
            if index == 0 and pdf:
                parts.insert(0, pdf)
            contents.append(types.Content(role="model" if message.role == "assistant" else "user", parts=parts))
        return contents

    async def json(self, prompt: str, schema: type[T], *, doc_id, system, fast, temperature) -> T:
        model = self.settings.gemini_fast_model if fast else self.settings.gemini_model
        config = types.GenerateContentConfig(
            system_instruction=system,
            temperature=temperature,
            response_mime_type="application/json",
            response_schema=schema,
        )

        async def run(pdf):
            return await self.client.aio.models.generate_content(
                model=model, contents=self._contents(pdf, [Message("user", prompt)]), config=config
            )

        response = await self._call(run, doc_id)
        if isinstance(response.parsed, schema):
            return response.parsed
        try:
            return schema.model_validate(json.loads(response.text or ""))
        except Exception as exc:
            raise ProviderUnavailable("réponse JSON illisible") from exc

    async def stream(self, messages: list[Message], *, doc_id, system, temperature) -> AsyncIterator[str]:
        config = types.GenerateContentConfig(system_instruction=system, temperature=temperature)

        async def run(pdf):
            return await self.client.aio.models.generate_content_stream(
                model=self.settings.gemini_model, contents=self._contents(pdf, messages), config=config
            )

        iterator = await self._call(run, doc_id)
        try:
            async for chunk in iterator:
                if chunk.text:
                    yield chunk.text
        except errors.APIError as exc:
            raise _unavailable(exc) from exc
