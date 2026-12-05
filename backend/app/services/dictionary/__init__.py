from functools import lru_cache
from typing import Optional
from app.config import get_settings
from app.services.dictionary.base import DictionaryResult
from app.services.dictionary.sqlite_provider import LocalSQLiteDictionaryProvider
from app.services.dictionary.mdx_provider import MdxDictionaryProvider


class CompositeDictionaryService:
    """Routes lookup across available providers (MDX if installed + Local SQLite ECDICT)."""

    def __init__(self) -> None:
        settings = get_settings()
        self.sqlite_provider = LocalSQLiteDictionaryProvider(settings.dict_db_path)
        self.mdx_provider = MdxDictionaryProvider(settings.dictionaries_dir)

    def lemmatize(self, word: str) -> str:
        return self.sqlite_provider.lemmatize(word)

    def lookup(self, word: str) -> DictionaryResult:
        # 1. Try local SQLite ECDICT + Kaoyan frequency base first (fast + carries exam metadata)
        base_res = self.sqlite_provider.lookup(word)

        # 2. If user installed an MDX dictionary, enrich definition/translation in Phase 2
        if self.mdx_provider.is_available():
            mdx_res = self.mdx_provider.lookup(base_res.lemma if base_res else word)
            if mdx_res and mdx_res.found:
                if base_res and base_res.found:
                    base_res.definition_en = mdx_res.definition_en or base_res.definition_en
                    base_res.translation_zh = mdx_res.translation_zh or base_res.translation_zh
                    base_res.provider = f"{mdx_res.provider}+{base_res.provider}"
                    return base_res
                return mdx_res

        if base_res is not None:
            return base_res

        return DictionaryResult(
            query=word.strip(),
            lemma=word.strip().lower(),
            found=False,
            provider="none",
        )

    def get_status(self) -> dict:
        return {
            "sqlite_ecdict": self.sqlite_provider.stats(),
            "mdx_extension": {
                "available": self.mdx_provider.is_available(),
                "detected_files": self.mdx_provider.list_detected_files(),
                "directory": str(self.mdx_provider.dictionaries_dir),
            },
        }


@lru_cache
def get_dictionary_service() -> CompositeDictionaryService:
    return CompositeDictionaryService()
