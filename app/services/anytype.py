import unicodedata
from typing import Any

import httpx

from ..config import Settings

PAGE_SIZE = 100


class AnytypeError(Exception):
    pass


def fold(text: str) -> str:
    return unicodedata.normalize("NFKD", text or "").encode("ascii", "ignore").decode().strip().lower()


class AnytypeClient:
    def __init__(self, settings: Settings, api_key: str | None = None):
        self.settings = settings
        self.api_key = api_key if api_key is not None else settings.anytype_api_key

    def _headers(self) -> dict:
        headers = {"Anytype-Version": self.settings.anytype_version, "Content-Type": "application/json"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        return headers

    async def request(self, method: str, path: str, *, json: Any = None, params: dict | None = None) -> Any:
        url = f"{self.settings.anytype_url.rstrip('/')}/v1{path}"
        try:
            async with httpx.AsyncClient(timeout=20) as client:
                response = await client.request(method, url, json=json, params=params, headers=self._headers())
        except httpx.ConnectError as exc:
            raise AnytypeError("Anytype ne répond pas. Ouvre l'application Anytype sur ton ordinateur.") from exc
        except httpx.HTTPError as exc:
            raise AnytypeError(f"Échec de la connexion à Anytype : {exc}") from exc

        if response.status_code == 401:
            raise AnytypeError("Clé Anytype refusée. Relance setup_anytype pour en créer une nouvelle.")
        if response.status_code >= 400:
            try:
                detail = response.json().get("message") or response.text
            except ValueError:
                detail = response.text
            raise AnytypeError(f"Anytype a refusé la requête ({response.status_code}) : {detail}")
        if not response.content:
            return None
        try:
            return response.json()
        except ValueError:
            return response.text

    async def paginate(self, method: str, path: str, *, json: Any = None) -> list[dict]:
        items, offset = [], 0
        while True:
            page = await self.request(method, path, json=json, params={"offset": offset, "limit": PAGE_SIZE})
            data = page.get("data") or []
            items.extend(data)
            if not page.get("pagination", {}).get("has_more") or not data:
                return items
            offset += len(data)

    async def ping(self) -> bool:
        try:
            await self.request("GET", "/spaces", params={"limit": 1})
            return True
        except AnytypeError:
            return False

    async def create_challenge(self, app_name: str) -> str:
        result = await self.request("POST", "/auth/challenges", json={"app_name": app_name})
        return result["challenge_id"]

    async def create_api_key(self, challenge_id: str, code: str) -> str:
        result = await self.request("POST", "/auth/api_keys", json={"challenge_id": challenge_id, "code": code})
        return result["api_key"]

    async def spaces(self) -> list[dict]:
        return await self.paginate("GET", "/spaces")

    async def types(self, space_id: str) -> list[dict]:
        return await self.paginate("GET", f"/spaces/{space_id}/types")

    async def properties(self, space_id: str) -> list[dict]:
        return await self.paginate("GET", f"/spaces/{space_id}/properties")

    async def collections(self, space_id: str) -> list[dict]:
        return await self.paginate("POST", f"/spaces/{space_id}/search", json={"types": ["collection", "set"]})

    async def tags(self, space_id: str, property_id: str) -> list[dict]:
        return await self.paginate("GET", f"/spaces/{space_id}/properties/{property_id}/tags")

    async def create_tag(self, space_id: str, property_id: str, name: str, color: str) -> dict:
        result = await self.request(
            "POST", f"/spaces/{space_id}/properties/{property_id}/tags", json={"name": name, "color": color}
        )
        return result["tag"]

    async def create_object(self, space_id: str, payload: dict) -> dict:
        result = await self.request("POST", f"/spaces/{space_id}/objects", json=payload)
        return result["object"]

    async def add_to_list(self, space_id: str, list_id: str, object_ids: list[str]) -> None:
        await self.request("POST", f"/spaces/{space_id}/lists/{list_id}/objects", json={"objects": object_ids})
