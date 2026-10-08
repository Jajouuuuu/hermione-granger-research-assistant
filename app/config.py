from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BASE_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    host: str = "127.0.0.1"
    port: int = 8765
    data_dir: Path = BASE_DIR / "data"

    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.5-flash"
    gemini_fast_model: str = "gemini-3.5-flash-lite"

    thesis_topic: str = ""
    contact_email: str = ""
    openalex_api_key: str = ""

    quiz_questions: int = 10
    quiz_pass_score: int = 8

    anytype_url: str = "http://127.0.0.1:31009"
    anytype_version: str = "2025-11-08"
    anytype_api_key: str = ""
    anytype_space_id: str = ""
    anytype_type_key: str = "page"
    anytype_list_id: str = ""
    anytype_tag_property: str = "tag"
    anytype_tag_info: str = "info"
    anytype_tag_paleo: str = "paléo"
    anytype_tag_info_color: str = "blue"
    anytype_tag_paleo_color: str = "orange"
    anytype_prop_authors: str = ""
    anytype_prop_year: str = ""
    anytype_prop_journal: str = ""
    anytype_prop_doi: str = ""

    @property
    def anytype_configured(self) -> bool:
        return bool(self.anytype_api_key and self.anytype_space_id)


@lru_cache
def get_settings() -> Settings:
    settings = Settings()
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    return settings
