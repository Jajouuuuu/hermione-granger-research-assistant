import random
import uuid

from pydantic import BaseModel, Field

from .. import prompts
from ..core import gemini, settings, store
from ..storage import now_iso

QUIZ = "quiz.json"


class QuizQuestion(BaseModel):
    question: str
    choices: list[str] = Field(min_length=2)
    answer: int
    explanation: str = ""
    page: int = 0


class GeneratedQuiz(BaseModel):
    questions: list[QuizQuestion]


class QuizError(Exception):
    pass


def _shuffle(question: QuizQuestion) -> dict:
    choices = question.choices[:4]
    answer = min(max(question.answer, 0), len(choices) - 1)
    order = list(range(len(choices)))
    random.shuffle(order)
    return {
        "question": question.question,
        "choices": [choices[i] for i in order],
        "answer": order.index(answer),
        "explanation": question.explanation,
        "page": question.page,
    }


def _public(quiz: dict | None) -> dict | None:
    if not quiz:
        return None
    return {
        "id": quiz["id"],
        "created_at": quiz["created_at"],
        "pass_score": quiz["pass_score"],
        "questions": [{"question": q["question"], "choices": q["choices"]} for q in quiz["questions"]],
        "attempts": quiz.get("attempts", []),
    }


def current(doc_id: str) -> dict | None:
    return _public(store.read_json(doc_id, QUIZ))


async def generate(doc_id: str) -> dict:
    count = settings.quiz_questions
    result = await gemini.json(prompts.QUIZ_PROMPT.format(count=count), GeneratedQuiz, doc_id=doc_id, temperature=0.7)
    questions = [_shuffle(q) for q in result.questions if len(q.choices) >= 2][:count]
    if len(questions) < count:
        raise QuizError("Gemini a généré un test incomplet. Relance la génération.")

    previous = store.read_json(doc_id, QUIZ) or {}
    quiz = {
        "id": uuid.uuid4().hex[:10],
        "created_at": now_iso(),
        "pass_score": settings.quiz_pass_score,
        "questions": questions,
        "attempts": previous.get("attempts", []),
    }
    store.write_json(doc_id, QUIZ, quiz)
    return _public(quiz)


def grade(doc_id: str, quiz_id: str, answers: list[int | None]) -> dict:
    quiz = store.read_json(doc_id, QUIZ)
    if not quiz or quiz["id"] != quiz_id:
        raise QuizError("Ce test n'est plus valide. Lance un nouveau test.")
    if any(a["quiz_id"] == quiz_id for a in quiz.get("attempts", [])):
        raise QuizError("Ce test a déjà été corrigé. Lance un nouveau test.")

    corrections = []
    for index, question in enumerate(quiz["questions"]):
        given = answers[index] if index < len(answers) else None
        corrections.append(
            {
                "given": given,
                "answer": question["answer"],
                "correct": given == question["answer"],
                "explanation": question["explanation"],
                "page": question["page"],
            }
        )

    score = sum(c["correct"] for c in corrections)
    passed = score >= quiz["pass_score"]
    attempt = {"quiz_id": quiz_id, "score": score, "total": len(corrections), "passed": passed, "at": now_iso()}
    quiz["attempts"] = quiz.get("attempts", []) + [attempt]
    store.write_json(doc_id, QUIZ, quiz)

    if passed:
        store.update_meta(doc_id, quiz_passed={"score": score, "total": len(corrections), "at": attempt["at"]})

    return {**attempt, "pass_score": quiz["pass_score"], "corrections": corrections}
