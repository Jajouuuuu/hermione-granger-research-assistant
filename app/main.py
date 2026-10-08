import logging

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from .config import BASE_DIR
from .core import anytype, gemini, settings
from .llm import LLMError
from .routes import documents, quiz, reading
from .services.anytype import AnytypeError
from .services.quiz import QuizError
from .services.vocabulary import VocabularyError
from .storage import DocumentNotFound

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")

STATIC_DIR = BASE_DIR / "static"

app = FastAPI(title="Hermione", docs_url="/api/docs", redoc_url=None)
app.include_router(documents.router)
app.include_router(reading.router)
app.include_router(quiz.router)


@app.exception_handler(DocumentNotFound)
async def not_found(_: Request, __: DocumentNotFound):
    return JSONResponse({"detail": "Document introuvable."}, status_code=404)


@app.exception_handler(LLMError)
async def llm_error(_: Request, exc: LLMError):
    return JSONResponse({"detail": str(exc)}, status_code=502)


@app.exception_handler(AnytypeError)
async def anytype_error(_: Request, exc: AnytypeError):
    return JSONResponse({"detail": str(exc)}, status_code=502)


@app.exception_handler(QuizError)
async def quiz_error(_: Request, exc: QuizError):
    return JSONResponse({"detail": str(exc)}, status_code=409)


@app.exception_handler(VocabularyError)
async def vocabulary_error(_: Request, exc: VocabularyError):
    return JSONResponse({"detail": str(exc)}, status_code=400)


@app.get("/api/status")
async def status():
    return {
        "gemini": gemini.available,
        "model": settings.gemini_model,
        "anytype": {
            "configured": settings.anytype_configured,
            "reachable": await anytype.ping() if settings.anytype_configured else False,
        },
        "quiz": {"questions": settings.quiz_questions, "pass_score": settings.quiz_pass_score},
    }


@app.get("/", include_in_schema=False)
def index():
    return FileResponse(STATIC_DIR / "index.html", headers={"Cache-Control": "no-cache"})


app.mount("/", StaticFiles(directory=STATIC_DIR), name="static")
