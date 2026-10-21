import logging
import time
from typing import AsyncIterator

from ..config import Settings
from ..storage import DocumentStore
from .base import LLMError, Message, ProviderUnavailable, T, usage
from .gemini import GeminiProvider
from .openai_compat import OpenAICompatProvider

__all__ = ["LLM", "LLMError", "Message", "usage"]

log = logging.getLogger(__name__)

FALLBACKS = {
    "cohere": {
        "label": "Cohere",
        "base_url": "https://api.cohere.ai/compatibility/v1",
        "max_chars": 350_000,
        "system_role": "developer",
        "json_schema_format": True,
    },
    "openrouter": {
        "label": "OpenRouter",
        "base_url": "https://openrouter.ai/api/v1",
        "max_chars": 400_000,
        "system_role": "system",
        "json_schema_format": False,
    },
}


class LLM:
    def __init__(self, settings: Settings, store: DocumentStore):
        self.providers = [GeminiProvider(settings, store)]
        for name in (n.strip().lower() for n in settings.fallback_order.split(",")):
            if name not in FALLBACKS:
                continue
            fast_model = getattr(settings, f"{name}_fast_model")
            routing = [fast_model, "openrouter/free"] if name == "openrouter" else None
            self.providers.append(
                OpenAICompatProvider(
                    name=name,
                    api_key=getattr(settings, f"{name}_api_key"),
                    model=getattr(settings, f"{name}_model"),
                    fast_model=fast_model,
                    store=store,
                    model_routing=[m for m in routing or [] if m],
                    **FALLBACKS[name],
                )
            )
        self._paused_until: dict[str, float] = {}

    @property
    def available(self) -> bool:
        return any(p.available for p in self.providers)

    @property
    def fallbacks(self) -> list[str]:
        return [p.label for p in self.providers[1:] if p.available]

    def _candidates(self, errors: list[str]) -> list:
        ready = [p for p in self.providers if p.available]
        if not ready:
            raise LLMError("Aucun modèle configuré : ajoute GEMINI_API_KEY (ou une clé de secours) dans le fichier .env.")
        now = time.monotonic()
        rested = [p for p in ready if self._paused_until.get(p.name, 0) <= now]
        if not rested:
            return ready
        errors.extend(f"{p.label} : en pause après une saturation" for p in ready if p not in rested)
        return rested

    def _failed(self, provider, exc: ProviderUnavailable, errors: list[str]) -> None:
        log.warning("%s indisponible : %s", provider.label, exc)
        errors.append(f"{provider.label} : {exc}")
        if exc.retry_after:
            self._paused_until[provider.name] = time.monotonic() + exc.retry_after

    @staticmethod
    def _used(provider, report: dict | None = None) -> None:
        for record in (usage.get(), report):
            if record is not None:
                record["provider"] = provider.label

    @staticmethod
    def _give_up(errors: list[str]) -> LLMError:
        return LLMError("Aucun modèle n'a pu répondre. " + " ; ".join(errors) + ". Réessaie dans une minute.")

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
        errors: list[str] = []
        for provider in self._candidates(errors):
            try:
                result = await provider.json(prompt, schema, doc_id=doc_id, system=system, fast=fast, temperature=temperature)
            except ProviderUnavailable as exc:
                self._failed(provider, exc, errors)
                continue
            self._used(provider)
            return result
        raise self._give_up(errors)

    async def stream(
        self,
        messages: list[Message],
        *,
        doc_id: str | None = None,
        system: str | None = None,
        temperature: float = 0.4,
        report: dict | None = None,
    ) -> AsyncIterator[str]:
        errors: list[str] = []
        for provider in self._candidates(errors):
            started = False
            try:
                async for chunk in provider.stream(messages, doc_id=doc_id, system=system, temperature=temperature):
                    if not started:
                        started = True
                        self._used(provider, report)
                    yield chunk
                if started:
                    return
                raise ProviderUnavailable("réponse vide")
            except ProviderUnavailable as exc:
                if started:
                    raise LLMError(f"{provider.label} s'est interrompu en cours de réponse : {exc}.") from exc
                self._failed(provider, exc, errors)
        raise self._give_up(errors)
