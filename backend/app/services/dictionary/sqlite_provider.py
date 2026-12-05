import re
import sqlite3
from pathlib import Path
from typing import Optional
from app.services.dictionary.base import DictionaryProvider, DictionaryResult


_CLEAN_RE = re.compile(r"[^a-zA-Z\-']")


def _corpus_label(bnc: int, frq: int) -> str:
    rank = min([r for r in (bnc, frq) if r and r > 0], default=0)
    if rank == 0:
        return "低频/专业词"
    if rank <= 2000:
        return f"极高频 (Top {rank})"
    if rank <= 5000:
        return f"核心高频 (Top {rank})"
    if rank <= 10000:
        return f"中高频 (Top {rank})"
    if rank <= 20000:
        return f"进阶词 (Top {rank})"
    return f"低频词 (#{rank})"


def _exam_level_label(is_ky: bool, real_freq: int, bnc: int, frq: int) -> str:
    if real_freq >= 15:
        return "考研高频核心"
    if real_freq >= 5:
        return "考研真题常考"
    if is_ky:
        return "考研大纲词汇"
    rank = min([r for r in (bnc, frq) if r and r > 0], default=99999)
    if rank <= 6000:
        return "高频拓展词"
    return "超纲/外刊进阶"


class LocalSQLiteDictionaryProvider(DictionaryProvider):
    """Offline SQLite dictionary built from ECDICT + Kaoyan real-exam frequency table."""

    name = "ecdict_sqlite"

    def __init__(self, db_path: Path):
        self.db_path = db_path

    def is_available(self) -> bool:
        return self.db_path.exists() and self.db_path.stat().st_size > 0

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path))
        conn.row_factory = sqlite3.Row
        return conn

    @staticmethod
    def normalize_token(word: str) -> str:
        cleaned = _CLEAN_RE.sub("", word.strip()).strip("-'").lower()
        return cleaned

    def _rule_candidates(self, token: str) -> list[str]:
        """Fallback morphological rules when a surface form isn't in word_forms."""
        cands: list[str] = []
        if len(token) <= 3:
            return cands
        if token.endswith("ies") and len(token) > 4:
            cands.append(token[:-3] + "y")
        if token.endswith("ied") and len(token) > 4:
            cands.append(token[:-3] + "y")
        if token.endswith("es") and len(token) > 3:
            cands.append(token[:-2])
            cands.append(token[:-1])
        if token.endswith("s") and not token.endswith("ss"):
            cands.append(token[:-1])
        if token.endswith("ing") and len(token) > 5:
            stem = token[:-3]
            cands.append(stem)
            cands.append(stem + "e")
            if len(stem) >= 2 and stem[-1] == stem[-2]:
                cands.append(stem[:-1])
        if token.endswith("ed") and len(token) > 4:
            stem = token[:-2]
            cands.append(stem)
            cands.append(stem + "e")
            if len(stem) >= 2 and stem[-1] == stem[-2]:
                cands.append(stem[:-1])
        if token.endswith("ly") and len(token) > 4:
            cands.append(token[:-2])
            if token.endswith("ily"):
                cands.append(token[:-3] + "y")
        if token.endswith("er") and len(token) > 4:
            cands.append(token[:-2])
            cands.append(token[:-1])
        if token.endswith("est") and len(token) > 5:
            cands.append(token[:-3])
            cands.append(token[:-2])
        return list(dict.fromkeys(cands))

    def lemmatize(self, word: str) -> str:
        token = self.normalize_token(word)
        if not token or not self.is_available():
            return token

        with self._connect() as conn:
            # 1. Exact lemma check in word_forms (gives canonical lemma for inflected words)
            row = conn.execute(
                "SELECT lemma FROM word_forms WHERE form = ? LIMIT 1", (token,)
            ).fetchone()
            if row:
                return row["lemma"]

            # 2. Direct hit in dict_entries
            exists = conn.execute(
                "SELECT word FROM dict_entries WHERE word_lower = ? LIMIT 1", (token,)
            ).fetchone()
            if exists:
                return exists["word"].lower()

            # 3. Rule-based fallback
            for cand in self._rule_candidates(token):
                exists = conn.execute(
                    "SELECT word FROM dict_entries WHERE word_lower = ? LIMIT 1", (cand,)
                ).fetchone()
                if exists:
                    return exists["word"].lower()

        return token

    def lookup(self, word: str) -> Optional[DictionaryResult]:
        token = self.normalize_token(word)
        if not token or not self.is_available():
            return None

        with self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM dict_entries WHERE word_lower = ? LIMIT 1", (token,)
            ).fetchone()

            lemma = token
            if row is None:
                # Check reverse lemmatization table
                form_row = conn.execute(
                    "SELECT lemma FROM word_forms WHERE form = ? LIMIT 1", (token,)
                ).fetchone()
                if form_row:
                    lemma = form_row["lemma"]
                    row = conn.execute(
                        "SELECT * FROM dict_entries WHERE word_lower = ? LIMIT 1", (lemma,)
                    ).fetchone()

            if row is None:
                for cand in self._rule_candidates(token):
                    row = conn.execute(
                        "SELECT * FROM dict_entries WHERE word_lower = ? LIMIT 1", (cand,)
                    ).fetchone()
                    if row is not None:
                        lemma = cand
                        break
            else:
                # If direct hit is merely an inflected stub (e.g. "hinge的名词复数") or lacks Kaoyan metadata
                # while its canonical lemma exists in word_forms, resolve to the canonical lemma!
                zh = row["translation_zh"] or ""
                is_inflection_stub = (not zh) or any(
                    marker in zh
                    for marker in (
                        "的复数",
                        "的名词复数",
                        "的过去式",
                        "的过去分词",
                        "的现在分词",
                        "的第三人称单数",
                        "的比较级",
                        "的最高级",
                    )
                )
                if is_inflection_stub or (not row["is_kaoyan"] and not row["kaoyan_real_freq"]):
                    form_row = conn.execute(
                        "SELECT lemma FROM word_forms WHERE form = ? AND lemma != ? LIMIT 1",
                        (token, token),
                    ).fetchone()
                    if form_row:
                        base_row = conn.execute(
                            "SELECT * FROM dict_entries WHERE word_lower = ? LIMIT 1",
                            (form_row["lemma"],),
                        ).fetchone()
                        if base_row is not None and (
                            is_inflection_stub
                            or base_row["is_kaoyan"]
                            or base_row["kaoyan_real_freq"]
                        ):
                            row = base_row
                            lemma = form_row["lemma"]

            if row is None:
                return DictionaryResult(
                    query=word.strip(),
                    lemma=token,
                    found=False,
                    provider=self.name,
                )

            tags = (row["tags"] or "").split()
            is_ky = "ky" in tags or bool(row["is_kaoyan"])
            real_freq = int(row["kaoyan_real_freq"] or 0)
            bnc = int(row["bnc_rank"] or 0)
            frq = int(row["frq_rank"] or 0)

            return DictionaryResult(
                query=word.strip(),
                lemma=row["word"].lower(),
                found=True,
                provider=self.name,
                phonetic=row["phonetic"] or "",
                pos=row["pos"] or "",
                translation_zh=(row["translation_zh"] or "").replace("\\n", "\n"),
                definition_en=(row["definition_en"] or "").replace("\\n", "\n"),
                is_kaoyan_syllabus=is_ky,
                kaoyan_real_freq=real_freq,
                corpus_freq_label=_corpus_label(bnc, frq),
                exam_level=_exam_level_label(is_ky, real_freq, bnc, frq),
                collins=int(row["collins"] or 0),
                oxford_3000=bool(row["oxford_3000"]),
            )

    def stats(self) -> dict:
        if not self.is_available():
            return {"available": False, "entries": 0, "forms": 0, "kaoyan_entries": 0}
        with self._connect() as conn:
            entries = conn.execute("SELECT COUNT(*) FROM dict_entries").fetchone()[0]
            forms = conn.execute("SELECT COUNT(*) FROM word_forms").fetchone()[0]
            ky = conn.execute(
                "SELECT COUNT(*) FROM dict_entries WHERE is_kaoyan = 1 OR kaoyan_real_freq > 0"
            ).fetchone()[0]
        return {
            "available": True,
            "entries": entries,
            "forms": forms,
            "kaoyan_entries": ky,
        }
