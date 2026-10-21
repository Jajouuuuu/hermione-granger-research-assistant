from fastapi import APIRouter
from pydantic import BaseModel, Field

from ..core import store
from ..services import categories

router = APIRouter(prefix="/api", tags=["catégories"])


class CategoryBody(BaseModel):
    name: str = Field(min_length=1, max_length=80)


class AssignBody(BaseModel):
    category: str | None = None


@router.get("/categories")
def list_categories():
    return categories.all_categories()


@router.post("/categories")
def create_category(body: CategoryBody):
    return categories.create(body.name)


@router.patch("/categories/{category_id}")
def rename_category(category_id: str, body: CategoryBody):
    return categories.rename(category_id, body.name)


@router.delete("/categories/{category_id}", status_code=204)
def delete_category(category_id: str):
    categories.delete(category_id)


@router.post("/categories/classify")
async def classify_unsorted():
    return await categories.classify_unsorted()


@router.put("/documents/{doc_id}/category")
def assign_category(doc_id: str, body: AssignBody):
    store.require(doc_id)
    return categories.assign(doc_id, body.category)


@router.post("/documents/{doc_id}/classify")
async def classify_document(doc_id: str):
    return await categories.classify(doc_id, force=True)
