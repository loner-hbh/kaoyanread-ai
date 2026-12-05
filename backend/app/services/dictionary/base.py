from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Optional


@dataclass
class DictionaryResult:
    query: str
    lemma: str
    found: bool
    provider: str
    phonetic: str = ""
    pos: str = ""
    translation_zh: str = ""
    definition_en: str = ""
    is_kaoyan_syllabus: bool = False
    kaoyan_real_freq: int = 0
    corpus_freq_label: str = ""
    exam_level: str = ""
    collins: int = 0
    oxford_3000: bool = False


class DictionaryProvider(ABC):
    """Abstract interface for dictionary providers (Local SQLite ECDICT, MDX, StarDict, etc.)."""

    name: str = "base"

    @abstractmethod
    def is_available(self) -> bool:
        raise NotImplementedError

    @abstractmethod
    def lookup(self, word: str) -> Optional[DictionaryResult]:
        raise NotImplementedError

    @abstractmethod
    def lemmatize(self, word: str) -> str:
        raise NotImplementedError
