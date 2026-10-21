from typing import Literal

from fastapi import APIRouter
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from ..core import store
from ..llm import LLMError
from ..services import chat, references, translation, vocabulary

router = APIRouter(prefix="/api/documents/{doc_id}", tags=["lecture"])

STREAM_ERROR = "\u0000"
PROVIDER_MARK = "\u0001"


class TranslateRequest(BaseModel):
    ids: list[str] = Field(min_length=1, max_length=400)


class VocabularyRequest(BaseModel):
    text: str = Field(min_length=1, max_length=400)
    paragraph_id: str
    side: Literal["source", "fr"] = "source"


class ChatContext(BaseModel):
    page: int | None = None
    text: str


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=8000)
    context: ChatContext | None = None


@router.post("/translate")
async def translate(doc_id: str, body: TranslateRequest):
    return {"translations": await translation.translate(doc_id, body.ids)}


@router.get("/chat")
def get_chat(doc_id: str):
    return chat.history(doc_id)


@router.delete("/chat", status_code=204)
def clear_chat(doc_id: str):
    chat.clear(doc_id)


@router.post("/chat")
async def ask(doc_id: str, body: ChatRequest):
    store.require(doc_id)
    context = body.context.model_dump() if body.context else None

    async def stream():
        record: dict = {}
        announced = False
        try:
            async for chunk in chat.ask(doc_id, body.message, context, report=record):
                if not announced:
                    announced = True
                    yield f"{PROVIDER_MARK}{record.get('provider', '')}{PROVIDER_MARK}"
                yield chunk
        except LLMError as exc:
            yield f"{STREAM_ERROR}{exc}"

    return StreamingResponse(stream(), media_type="text/plain; charset=utf-8", headers={"Cache-Control": "no-cache"})


@router.get("/references")
async def get_references(doc_id: str, refresh: bool = False):
    return await references.get_references(doc_id, refresh=refresh)


@router.get("/vocabulary")
def get_vocabulary(doc_id: str):
    store.require(doc_id)
    return vocabulary.entries(doc_id)


@router.post("/vocabulary")
async def add_vocabulary(doc_id: str, body: VocabularyRequest):
    return await vocabulary.add(doc_id, body.text, body.paragraph_id, body.side)


@router.delete("/vocabulary/{entry_id}", status_code=204)
def delete_vocabulary(doc_id: str, entry_id: str):
    vocabulary.remove(doc_id, entry_id)
