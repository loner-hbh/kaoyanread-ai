import threading
from datetime import datetime
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session, selectinload

from app.db.database import SessionLocal, get_db
from app.db.models import Article, DailyEdition
from app.schemas.edition import (
    ArticleSummaryOut,
    EditionDetailOut,
    EditionImportPayload,
    EditionSummaryOut,
)
from app.services.pipeline import import_edition_payload, run_automated_daily_pipeline

router = APIRouter(prefix="/api/editions", tags=["editions"])

_JOB_LOCK = threading.Lock()
_JOB_STATE: dict = {
    "running": False,
    "edition_date": None,
    "message": "空闲",
    "last_result": None,
    "error": None,
    "updated_at": None,
}


def _set_job_state(**kwargs) -> None:
    with _JOB_LOCK:
        _JOB_STATE.update(kwargs)
        _JOB_STATE["updated_at"] = datetime.now().isoformat()


def _to_article_summary(art: Article) -> ArticleSummaryOut:
    return ArticleSummaryOut(
        id=art.id,
        display_order=art.display_order,
        title=art.title,
        title_zh=art.title_zh,
        source_name=art.source_name,
        source_url=art.source_url,
        published_source_at=art.published_source_at,
        category=art.category,
        tier=art.tier,
        word_count=art.word_count,
        read_minutes=art.read_minutes,
        fit_exam1=art.fit_exam1,
        fit_exam2=art.fit_exam2,
        difficulty=art.difficulty,
        editorial_note=art.editorial_note,
        is_read=art.is_read,
        vocab_count=len(art.vocab_items),
        expression_count=len(art.expressions),
    )


@router.get("", response_model=list[EditionSummaryOut])
def list_editions(db: Session = Depends(get_db)):
    rows = db.query(DailyEdition).order_by(DailyEdition.edition_date.desc()).limit(60).all()
    return [
        EditionSummaryOut(
            id=r.id,
            edition_date=r.edition_date,
            status=r.status,
            provider_used=r.provider_used,
            article_count=r.article_count,
            source_fetched_count=r.source_fetched_count,
            published_at=r.published_at,
        )
        for r in rows
    ]


@router.get("/job/status")
def get_job_status():
    with _JOB_LOCK:
        return dict(_JOB_STATE)


@router.get("/latest", response_model=Optional[EditionDetailOut])
def get_latest_edition(
    exam_type: int = Query(default=1, ge=1, le=2),
    db: Session = Depends(get_db),
):
    ed = (
        db.query(DailyEdition)
        .options(
            selectinload(DailyEdition.articles).selectinload(Article.vocab_items),
            selectinload(DailyEdition.articles).selectinload(Article.expressions),
        )
        .filter(DailyEdition.status == "published")
        .order_by(DailyEdition.edition_date.desc())
        .first()
    )
    if ed is None:
        return None
    return _format_edition_detail(ed, exam_type)


@router.get("/{edition_date}", response_model=EditionDetailOut)
def get_edition_by_date(
    edition_date: str,
    exam_type: int = Query(default=1, ge=1, le=2),
    db: Session = Depends(get_db),
):
    ed = (
        db.query(DailyEdition)
        .options(
            selectinload(DailyEdition.articles).selectinload(Article.vocab_items),
            selectinload(DailyEdition.articles).selectinload(Article.expressions),
        )
        .filter(DailyEdition.edition_date == edition_date)
        .first()
    )
    if ed is None:
        raise HTTPException(status_code=404, detail=f"未找到 {edition_date} 期次")
    return _format_edition_detail(ed, exam_type)


def _format_edition_detail(ed: DailyEdition, exam_type: int) -> EditionDetailOut:
    # Sort: intensive always on top, then prioritized by selected exam fit score
    def sort_key(a: Article):
        tier_rank = 0 if a.tier == "intensive" else 1
        fit = a.fit_exam1 if exam_type == 1 else a.fit_exam2
        return (tier_rank, -fit, a.display_order)

    ordered = sorted(ed.articles, key=sort_key)
    return EditionDetailOut(
        id=ed.id,
        edition_date=ed.edition_date,
        status=ed.status,
        provider_used=ed.provider_used,
        article_count=ed.article_count,
        source_fetched_count=ed.source_fetched_count,
        published_at=ed.published_at,
        articles=[_to_article_summary(a) for a in ordered],
    )


@router.post("/import", response_model=EditionSummaryOut)
def import_edition(payload: EditionImportPayload, db: Session = Depends(get_db)):
    ed = import_edition_payload(db, payload)
    return EditionSummaryOut(
        id=ed.id,
        edition_date=ed.edition_date,
        status=ed.status,
        provider_used=ed.provider_used,
        article_count=ed.article_count,
        source_fetched_count=ed.source_fetched_count,
        published_at=ed.published_at,
    )


@router.post("/generate")
def trigger_generate_edition(
    edition_date: Optional[str] = Query(default=None),
    count: int = Query(default=10, ge=1, le=15),
):
    target_date = edition_date or datetime.now().strftime("%Y-%m-%d")
    with _JOB_LOCK:
        if _JOB_STATE["running"]:
            return {"accepted": False, "detail": "已有采选任务正在运行中", "state": dict(_JOB_STATE)}
        _JOB_STATE.update(
            {
                "running": True,
                "edition_date": target_date,
                "message": "任务启动中...",
                "error": None,
                "last_result": None,
                "updated_at": datetime.now().isoformat(),
            }
        )

    def _worker():
        try:
            with SessionLocal() as db:
                result = run_automated_daily_pipeline(
                    db,
                    edition_date=target_date,
                    target_count=count,
                    progress_cb=lambda msg: _set_job_state(message=msg),
                )
            _set_job_state(running=False, last_result=result, message=result.get("message", "任务完成"))
        except Exception as exc:
            _set_job_state(running=False, error=str(exc), message=f"任务失败: {exc}")

    threading.Thread(target=_worker, daemon=True).start()
    return {"accepted": True, "edition_date": target_date}
