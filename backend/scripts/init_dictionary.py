"""
Initialize offline SQLite dictionary (data/dict.db) from open-source ECDICT + Kaoyan real-exam frequency seed.

Usage:
    python backend/scripts/init_dictionary.py --mode full   # Download full ~770k ECDICT release (recommended)
    python backend/scripts/init_dictionary.py --mode mini   # Fast ~15k ECDICT mini + seed
    python backend/scripts/init_dictionary.py --mode seed   # Seed CSV only (offline fallback)
"""
from __future__ import annotations

import argparse
import csv
import io
import sqlite3
import sys
import zipfile
from pathlib import Path
import httpx

PROJECT_ROOT = Path(__file__).resolve().parents[2]
DATA_DIR = PROJECT_ROOT / "data"
DICT_DB_PATH = DATA_DIR / "dict.db"
SEED_CSV_PATH = DATA_DIR / "seed_kaoyan_freq.csv"

ECDICT_FULL_URLS = [
    "https://github.com/skywind3000/ECDICT/releases/download/1.0.28/ecdict-sqlite-28.zip",
]
ECDICT_MINI_URLS = [
    "https://raw.githubusercontent.com/skywind3000/ECDICT/master/ecdict.mini.csv",
    "https://cdn.jsdelivr.net/gh/skywind3000/ECDICT@master/ecdict.mini.csv",
]


def create_schema(conn: sqlite3.Connection) -> None:
    conn.executescript(
        """
        PRAGMA journal_mode=WAL;
        PRAGMA synchronous=NORMAL;

        DROP TABLE IF EXISTS dict_entries;
        DROP TABLE IF EXISTS word_forms;

        CREATE TABLE dict_entries (
            word TEXT NOT NULL,
            word_lower TEXT PRIMARY KEY,
            phonetic TEXT DEFAULT '',
            definition_en TEXT DEFAULT '',
            translation_zh TEXT DEFAULT '',
            pos TEXT DEFAULT '',
            collins INTEGER DEFAULT 0,
            oxford_3000 INTEGER DEFAULT 0,
            tags TEXT DEFAULT '',
            bnc_rank INTEGER DEFAULT 0,
            frq_rank INTEGER DEFAULT 0,
            is_kaoyan INTEGER DEFAULT 0,
            kaoyan_real_freq INTEGER DEFAULT 0
        );

        CREATE TABLE word_forms (
            form TEXT NOT NULL,
            lemma TEXT NOT NULL,
            PRIMARY KEY (form, lemma)
        );
        CREATE INDEX idx_word_forms_form ON word_forms(form);
        CREATE INDEX idx_dict_kaoyan ON dict_entries(is_kaoyan, kaoyan_real_freq);
        """
    )


def parse_exchange_forms(lemma: str, exchange: str) -> list[tuple[str, str]]:
    """
    ECDICT exchange format: e.g. 'p:went/d:gone/i:going/3:goes/0:go'
    Returns list of (inflected_form, canonical_lemma).
    """
    if not exchange:
        return []
    lemma_l = lemma.strip().lower()
    forms: list[tuple[str, str]] = []
    target_lemma = lemma_l

    parts = exchange.split("/")
    for part in parts:
        if ":" not in part:
            continue
        code, val = part.split(":", 1)
        val_l = val.strip().lower()
        if not val_l:
            continue
        if code == "0":
            # '0' points to the base lemma of this word
            target_lemma = val_l
            forms.append((lemma_l, target_lemma))
        elif code in {"p", "d", "i", "3", "s", "r", "t"}:
            forms.append((val_l, lemma_l))
    return forms


def download_bytes(urls: list[str], timeout: float = 60.0) -> bytes | None:
    for url in urls:
        print(f"[dict] Downloading: {url}")
        try:
            with httpx.Client(follow_redirects=True, timeout=timeout) as client:
                resp = client.get(url)
                if resp.status_code == 200 and len(resp.content) > 1024:
                    print(f"[dict] Downloaded {len(resp.content) / (1024 * 1024):.2f} MB")
                    return resp.content
                print(f"[dict] Unexpected status {resp.status_code} from {url}")
        except Exception as exc:
            print(f"[dict] Failed {url}: {exc}")
    return None


def import_ecdict_sqlite_zip(conn: sqlite3.Connection, zip_bytes: bytes) -> int:
    tmp_db = DATA_DIR / "_tmp_ecdict_source.db"
    try:
        with zipfile.ZipFile(io.BytesIO(zip_bytes)) as zf:
            db_names = [n for n in zf.namelist() if n.endswith(".db")]
            if not db_names:
                raise RuntimeError("No .db file inside ecdict zip")
            with zf.open(db_names[0]) as src, open(tmp_db, "wb") as dst:
                dst.write(src.read())

        src_conn = sqlite3.connect(str(tmp_db))
        src_conn.row_factory = sqlite3.Row
        rows = src_conn.execute(
            "SELECT word, phonetic, definition, translation, pos, collins, oxford, tag, bnc, frq, exchange FROM stardict"
        )

        entry_batch: list[tuple] = []
        form_batch: list[tuple[str, str]] = []
        total = 0

        for r in rows:
            word = (r["word"] or "").strip()
            if not word:
                continue
            word_l = word.lower()
            tags = r["tag"] or ""
            is_ky = 1 if "ky" in tags.split() else 0
            entry_batch.append(
                (
                    word,
                    word_l,
                    r["phonetic"] or "",
                    r["definition"] or "",
                    r["translation"] or "",
                    r["pos"] or "",
                    int(r["collins"] or 0),
                    int(r["oxford"] or 0),
                    tags,
                    int(r["bnc"] or 0),
                    int(r["frq"] or 0),
                    is_ky,
                    0,
                )
            )
            form_batch.extend(parse_exchange_forms(word, r["exchange"] or ""))
            total += 1

            if len(entry_batch) >= 20000:
                conn.executemany(
                    "INSERT OR REPLACE INTO dict_entries VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
                    entry_batch,
                )
                if form_batch:
                    conn.executemany(
                        "INSERT OR IGNORE INTO word_forms VALUES (?,?)", form_batch
                    )
                conn.commit()
                entry_batch.clear()
                form_batch.clear()
                print(f"[dict] Imported {total} entries...")

        if entry_batch:
            conn.executemany(
                "INSERT OR REPLACE INTO dict_entries VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
                entry_batch,
            )
        if form_batch:
            conn.executemany("INSERT OR IGNORE INTO word_forms VALUES (?,?)", form_batch)
        conn.commit()
        src_conn.close()
        return total
    finally:
        if tmp_db.exists():
            tmp_db.unlink()


def import_ecdict_csv_bytes(conn: sqlite3.Connection, csv_bytes: bytes) -> int:
    text = csv_bytes.decode("utf-8", errors="replace")
    reader = csv.DictReader(io.StringIO(text))
    entry_batch: list[tuple] = []
    form_batch: list[tuple[str, str]] = []
    total = 0
    for r in reader:
        word = (r.get("word") or "").strip()
        if not word:
            continue
        word_l = word.lower()
        tags = r.get("tag") or ""
        is_ky = 1 if "ky" in tags.split() else 0
        entry_batch.append(
            (
                word,
                word_l,
                r.get("phonetic") or "",
                r.get("definition") or "",
                r.get("translation") or "",
                r.get("pos") or "",
                int(r.get("collins") or 0) if (r.get("collins") or "").isdigit() else 0,
                int(r.get("oxford") or 0) if (r.get("oxford") or "").isdigit() else 0,
                tags,
                int(r.get("bnc") or 0) if (r.get("bnc") or "").isdigit() else 0,
                int(r.get("frq") or 0) if (r.get("frq") or "").isdigit() else 0,
                is_ky,
                0,
            )
        )
        form_batch.extend(parse_exchange_forms(word, r.get("exchange") or ""))
        total += 1

    conn.executemany(
        "INSERT OR REPLACE INTO dict_entries VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
        entry_batch,
    )
    if form_batch:
        conn.executemany("INSERT OR IGNORE INTO word_forms VALUES (?,?)", form_batch)
    conn.commit()
    return total


def merge_kaoyan_seed(conn: sqlite3.Connection) -> int:
    if not SEED_CSV_PATH.exists():
        print(f"[dict] Seed CSV not found: {SEED_CSV_PATH}")
        return 0
    updated = 0
    with open(SEED_CSV_PATH, "r", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        for row in reader:
            word = (row.get("word") or "").strip()
            if not word:
                continue
            word_l = word.lower()
            freq = int(row.get("real_exam_freq") or 0)
            phonetic = (row.get("phonetic") or "").strip()
            pos = (row.get("pos") or "").strip()
            trans = (row.get("translation_zh") or "").strip()

            existing = conn.execute(
                "SELECT word_lower, phonetic, translation_zh, pos FROM dict_entries WHERE word_lower = ?",
                (word_l,),
            ).fetchone()
            if existing:
                conn.execute(
                    """
                    UPDATE dict_entries
                    SET is_kaoyan = 1,
                        kaoyan_real_freq = ?,
                        phonetic = CASE WHEN phonetic = '' THEN ? ELSE phonetic END,
                        pos = CASE WHEN pos = '' THEN ? ELSE pos END,
                        translation_zh = CASE WHEN translation_zh = '' THEN ? ELSE translation_zh END
                    WHERE word_lower = ?
                    """,
                    (freq, phonetic, pos, trans, word_l),
                )
            else:
                conn.execute(
                    """
                    INSERT INTO dict_entries
                    (word, word_lower, phonetic, definition_en, translation_zh, pos, collins, oxford_3000, tags, bnc_rank, frq_rank, is_kaoyan, kaoyan_real_freq)
                    VALUES (?, ?, ?, '', ?, ?, 3, 1, 'ky', 1500, 1500, 1, ?)
                    """,
                    (word, word_l, phonetic, trans, pos, freq),
                )
            updated += 1
    conn.commit()
    return updated


def main() -> int:
    parser = argparse.ArgumentParser(description="Build local SQLite dictionary (ECDICT + Kaoyan frequency)")
    parser.add_argument(
        "--mode",
        choices=["full", "mini", "seed"],
        default="full",
        help="full (~770k ECDICT), mini (~15k ECDICT), or seed (offline CSV only)",
    )
    args = parser.parse_args()

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(DICT_DB_PATH))
    create_schema(conn)

    imported = 0
    if args.mode == "full":
        data = download_bytes(ECDICT_FULL_URLS, timeout=120.0)
        if data:
            imported = import_ecdict_sqlite_zip(conn, data)
        else:
            print("[dict] Full ECDICT download failed, falling back to mini...")
            mini = download_bytes(ECDICT_MINI_URLS, timeout=30.0)
            if mini:
                imported = import_ecdict_csv_bytes(conn, mini)
    elif args.mode == "mini":
        mini = download_bytes(ECDICT_MINI_URLS, timeout=30.0)
        if mini:
            imported = import_ecdict_csv_bytes(conn, mini)

    seed_count = merge_kaoyan_seed(conn)
    total_entries = conn.execute("SELECT COUNT(*) FROM dict_entries").fetchone()[0]
    total_forms = conn.execute("SELECT COUNT(*) FROM word_forms").fetchone()[0]
    total_ky = conn.execute(
        "SELECT COUNT(*) FROM dict_entries WHERE is_kaoyan = 1 OR kaoyan_real_freq > 0"
    ).fetchone()[0]
    conn.close()

    print(
        f"[dict] Done! DB={DICT_DB_PATH} | imported={imported} | seed_merged={seed_count} "
        f"| total_entries={total_entries} | word_forms={total_forms} | kaoyan_entries={total_ky}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
