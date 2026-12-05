from pathlib import Path
from typing import Optional
from app.services.dictionary.base import DictionaryProvider, DictionaryResult


class MdxDictionaryProvider(DictionaryProvider):
    """
    Extension hook for user-supplied local MDX dictionaries (e.g. Oxford, Longman, Collins).
    Place licensed .mdx files under data/dictionaries/ and install `readmdict` in Phase 2 to activate.
    """

    name = "local_mdx"

    def __init__(self, dictionaries_dir: Path):
        self.dictionaries_dir = dictionaries_dir
        self._mdx_files = sorted(dictionaries_dir.glob("*.mdx")) if dictionaries_dir.exists() else []
        self._driver_ready = False
        try:
            import readmdict  # type: ignore  # noqa: F401

            self._driver_ready = True
        except ImportError:
            self._driver_ready = False

    def list_detected_files(self) -> list[str]:
        if not self.dictionaries_dir.exists():
            return []
        self._mdx_files = sorted(self.dictionaries_dir.glob("*.mdx"))
        return [p.name for p in self._mdx_files]

    def is_available(self) -> bool:
        return self._driver_ready and len(self.list_detected_files()) > 0

    def lemmatize(self, word: str) -> str:
        return word.strip().lower()

    def lookup(self, word: str) -> Optional[DictionaryResult]:
        # Phase 2 hook: when readmdict is installed and .mdx files exist, query indexed MDX entries here.
        if not self.is_available():
            return None
        return None
