from typing import AsyncIterator

from google.genai import types

from .. import prompts
from ..core import gemini, settings, store
from ..storage import now_iso

HISTORY = "chat.json"
MAX_TURNS = 30


def history(doc_id: str) -> list[dict]:
    return store.read_json(doc_id, HISTORY, [])


def clear(doc_id: str) -> None:
    store.remove_json(doc_id, HISTORY)


def _append(doc_id: str, *messages: dict) -> None:
    store.update_json(doc_id, HISTORY, lambda current: current + list(messages), default=[])


def build_question(message: str, context: dict | None) -> str:
    if not context or not context.get("text"):
        return message
    return prompts.EXPLAIN_CONTEXT.format(page=context.get("page", "?"), text=context["text"], question=message)


async def ask(doc_id: str, message: str, context: dict | None = None) -> AsyncIterator[str]:
    question = build_question(message, context)
    contents = [
        types.Content(role="user", parts=[types.Part.from_text(text=prompts.CHAT_PRIMER)]),
        types.Content(role="model", parts=[types.Part.from_text(text=prompts.CHAT_PRIMER_ACK)]),
    ]
    for turn in history(doc_id)[-MAX_TURNS:]:
        role = "model" if turn["role"] == "assistant" else "user"
        contents.append(types.Content(role=role, parts=[types.Part.from_text(text=turn["prompt"])]))
    contents.append(types.Content(role="user", parts=[types.Part.from_text(text=question)]))

    system = prompts.CHAT_SYSTEM.format(thesis=prompts.thesis_line(settings.thesis_topic))
    answer = []
    async for chunk in gemini.stream(contents, doc_id=doc_id, system=system):
        answer.append(chunk)
        yield chunk

    text = "".join(answer).strip()
    if text:
        _append(
            doc_id,
            {"role": "user", "text": message, "prompt": question, "context": context, "at": now_iso()},
            {"role": "assistant", "text": text, "prompt": text, "at": now_iso()},
        )
