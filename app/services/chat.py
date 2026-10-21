from typing import AsyncIterator

from .. import prompts
from ..core import llm, settings, store
from ..llm import Message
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


async def ask(doc_id: str, message: str, context: dict | None = None, report: dict | None = None) -> AsyncIterator[str]:
    question = build_question(message, context)
    messages = [Message("user", prompts.CHAT_PRIMER), Message("assistant", prompts.CHAT_PRIMER_ACK)]
    for turn in history(doc_id)[-MAX_TURNS:]:
        messages.append(Message("assistant" if turn["role"] == "assistant" else "user", turn["prompt"]))
    messages.append(Message("user", question))

    system = prompts.CHAT_SYSTEM.format(thesis=prompts.thesis_line(settings.thesis_topic))
    answer = []
    async for chunk in llm.stream(messages, doc_id=doc_id, system=system, report=report):
        answer.append(chunk)
        yield chunk

    text = "".join(answer).strip()
    if text:
        _append(
            doc_id,
            {"role": "user", "text": message, "prompt": question, "context": context, "at": now_iso()},
            {"role": "assistant", "text": text, "prompt": text, "at": now_iso()},
        )
