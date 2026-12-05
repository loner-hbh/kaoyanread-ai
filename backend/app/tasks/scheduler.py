"""
Local APScheduler for daily 06:30 preparation -> 08:00 availability.
When LLM_PROVIDER=antigravity, fetches candidate pool automatically so Antigravity can curate immediately.
When LLM_PROVIDER=gemini|deepseek, runs the full automated pipeline.
"""
from __future__ import annotations

import logging
from datetime import datetime
from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.cron import CronTrigger

from app.config import get_settings
from app.db.database import SessionLocal
from app.db.models import DailyEdition
from app.services.pipeline import run_automated_daily_pipeline

logger = logging.getLogger("kaoyanread.scheduler")
_scheduler: BackgroundScheduler | None = None


def _daily_job() -> None:
    today = datetime.now().strftime("%Y-%m-%d")
    logger.info("Scheduled daily job triggered for %s", today)
    try:
        with SessionLocal() as db:
            exists = (
                db.query(DailyEdition)
                .filter(DailyEdition.edition_date == today, DailyEdition.status == "published")
                .first()
            )
            if exists is not None:
                logger.info("Edition %s already published; skipping.", today)
                return
            res = run_automated_daily_pipeline(db, edition_date=today, target_count=10)
            logger.info("Daily job result: %s", res)
    except Exception as exc:
        logger.exception("Daily scheduled job failed: %s", exc)


def start_scheduler() -> None:
    global _scheduler
    settings = get_settings()
    if not settings.scheduler_enabled:
        return
    if _scheduler is not None:
        return

    _scheduler = BackgroundScheduler()
    _scheduler.add_job(
        _daily_job,
        CronTrigger(
            hour=settings.schedule_prepare_hour,
            minute=settings.schedule_prepare_minute,
        ),
        id="daily_kaoyan_edition",
        replace_existing=True,
    )
    _scheduler.start()
    logger.info(
        "Scheduler started: daily preparation at %02d:%02d",
        settings.schedule_prepare_hour,
        settings.schedule_prepare_minute,
    )


def stop_scheduler() -> None:
    global _scheduler
    if _scheduler is not None:
        _scheduler.shutdown(wait=False)
        _scheduler = None
