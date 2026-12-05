"""
Unified CLI for local runs, Antigravity collaboration, and GitHub Actions cloud scheduling.

Examples:
    python -m app.cli fetch --date 2026-12-03
    python -m app.cli import-edition --file ../data/editions/2026-12-03.json
    python -m app.cli run-daily --date 2026-12-03
"""
from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime
from pathlib import Path

from app.db.database import SessionLocal, init_db
from app.schemas.edition import EditionImportPayload
from app.services.fetcher import fetch_daily_candidates
from app.services.pipeline import import_edition_payload, run_automated_daily_pipeline


def _today_str() -> str:
    return datetime.now().strftime("%Y-%m-%d")


def cmd_fetch(args: argparse.Namespace) -> int:
    init_db()
    path, cands = fetch_daily_candidates(
        edition_date=args.date,
        lookback_hours=args.lookback_hours,
        max_candidates=args.max_candidates,
    )
    print(f"[fetch] Saved {len(cands)} candidates to {path}")
    return 0


def cmd_import(args: argparse.Namespace) -> int:
    init_db()
    src = Path(args.file)
    if not src.exists():
        print(f"[import] File not found: {src}", file=sys.stderr)
        return 1
    raw = json.loads(src.read_text(encoding="utf-8"))
    payload = EditionImportPayload.model_validate(raw)
    with SessionLocal() as db:
        edition = import_edition_payload(db, payload)
        print(
            f"[import] Published edition {edition.edition_date} "
            f"(articles={edition.article_count}, provider={edition.provider_used})"
        )
    return 0


def cmd_run_daily(args: argparse.Namespace) -> int:
    init_db()
    with SessionLocal() as db:
        result = run_automated_daily_pipeline(
            db,
            edition_date=args.date,
            target_count=args.count,
            progress_cb=lambda m: print(f"[pipeline] {m}", flush=True),
        )
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(prog="kaoyanread-cli")
    sub = parser.add_subparsers(dest="command", required=True)

    p_fetch = sub.add_parser("fetch", help="Fetch daily candidate articles from open English sources")
    p_fetch.add_argument("--date", default=_today_str())
    p_fetch.add_argument("--lookback-hours", type=int, default=48)
    p_fetch.add_argument("--max-candidates", type=int, default=40)
    p_fetch.set_defaults(func=cmd_fetch)

    p_imp = sub.add_parser("import-edition", help="Verify, enrich with ECDICT/Kaoyan freq, and import edition JSON")
    p_imp.add_argument("--file", required=True, help="Path to edition JSON file")
    p_imp.set_defaults(func=cmd_import)

    p_run = sub.add_parser("run-daily", help="Run full daily fetch + LLM curation pipeline")
    p_run.add_argument("--date", default=_today_str())
    p_run.add_argument("--count", type=int, default=10)
    p_run.set_defaults(func=cmd_run_daily)

    args = parser.parse_args()
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
