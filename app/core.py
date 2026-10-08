from .config import get_settings
from .llm import Gemini
from .services.anytype import AnytypeClient
from .storage import DocumentStore

settings = get_settings()
store = DocumentStore(settings.data_dir)
gemini = Gemini(settings, store)
anytype = AnytypeClient(settings)
