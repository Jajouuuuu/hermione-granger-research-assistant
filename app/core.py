from .config import get_settings
from .llm import LLM
from .services.anytype import AnytypeClient
from .storage import DocumentStore

settings = get_settings()
store = DocumentStore(settings.data_dir)
llm = LLM(settings, store)
anytype = AnytypeClient(settings)
