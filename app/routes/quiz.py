from fastapi import APIRouter
from pydantic import BaseModel

from ..core import settings, store
from ..llm import LLMError
from ..services import quiz, synthesis
from ..services.anytype import AnytypeError

router = APIRouter(prefix="/api/documents/{doc_id}", tags=["quiz"])


class SubmitRequest(BaseModel):
    quiz_id: str
    answers: list[int | None]


class ExportRequest(BaseModel):
    force: bool = False


@router.get("/quiz")
def get_quiz(doc_id: str):
    store.require(doc_id)
    return {"quiz": quiz.current(doc_id), "anytype": store.get_meta(doc_id).get("anytype")}


@router.post("/quiz")
async def new_quiz(doc_id: str):
    return {"quiz": await quiz.generate(doc_id)}


@router.post("/quiz/submit")
async def submit(doc_id: str, body: SubmitRequest):
    result = quiz.grade(doc_id, body.quiz_id, body.answers)
    if result["passed"] and settings.anytype_configured:
        try:
            result["anytype"] = await synthesis.export_to_anytype(doc_id)
        except (AnytypeError, LLMError) as exc:
            result["anytype_error"] = str(exc)
    elif result["passed"]:
        result["anytype_error"] = "Anytype n'est pas configuré. Lance setup_anytype pour le connecter."
    return result


@router.get("/synthesis")
async def get_synthesis(doc_id: str, refresh: bool = False):
    return await synthesis.get_synthesis(doc_id, refresh=refresh)


@router.post("/anytype")
async def export(doc_id: str, body: ExportRequest):
    return await synthesis.export_to_anytype(doc_id, force=body.force)
