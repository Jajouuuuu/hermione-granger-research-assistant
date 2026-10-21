from contextvars import ContextVar
from dataclasses import dataclass
from typing import Literal, TypeVar

from pydantic import BaseModel

T = TypeVar("T", bound=BaseModel)

usage: ContextVar[dict | None] = ContextVar("llm_usage", default=None)


class LLMError(Exception):
    pass


class ProviderUnavailable(Exception):
    def __init__(self, reason: str, retry_after: float = 0):
        super().__init__(reason)
        self.retry_after = retry_after


@dataclass
class Message:
    role: Literal["user", "assistant"]
    text: str
