import json
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session, selectinload

from app.db.database import get_db
from app.db.models import Article
from app.schemas.edition import (
    ArticleDetailOut,
    ExpressionPayload,
    ParagraphPayload,
    SummaryEvaluateRequest,
    SummaryEvaluateResponse,
    VocabPayload,
)
from app.services.summary_service import evaluate_article_summary

router = APIRouter(prefix="/api/articles", tags=["articles"])


class ReadStatePatch(BaseModel):
    is_read: bool


@router.get("/{article_id}", response_model=ArticleDetailOut)
def get_article_detail(article_id: int, db: Session = Depends(get_db)):
    art = (
        db.query(Article)
        .options(
            selectinload(Article.paragraphs),
            selectinload(Article.vocab_items),
            selectinload(Article.expressions),
        )
        .filter(Article.id == article_id)
        .first()
    )
    if art is None:
        raise HTTPException(status_code=404, detail="文章不存在")

    return ArticleDetailOut(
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
        full_translation=art.full_translation,
        structure_summary=art.structure_summary,
        paragraphs=[
            ParagraphPayload(seq_no=p.seq_no, en_text=p.en_text, zh_text=p.zh_text)
            for p in art.paragraphs
        ],
        vocab_items=[
            VocabPayload(
                lemma=v.lemma,
                surface_forms=json.loads(v.surface_forms_json or "[]"),
                article_count=v.article_count,
                paragraph_seqs=json.loads(v.paragraph_seqs_json or "[]"),
                exam_level=v.exam_level,
                real_exam_freq=v.real_exam_freq,
                corpus_freq_rank=v.corpus_freq_rank,
                phonetic=v.phonetic,
                pos=v.pos,
                dict_meaning=v.dict_meaning,
                context_meaning=v.context_meaning,
                is_polysemy=v.is_polysemy,
                context_note=v.context_note,
            )
            for v in art.vocab_items
        ],
        expressions=[
            ExpressionPayload(
                expression=e.expression,
                meaning_zh=e.meaning_zh,
                usage_type="writing_upgrade"
                if e.usage_type == "writing_upgrade"
                else "reading_collocation",
                writing_tip=e.writing_tip,
                paragraph_seq=e.paragraph_seq,
                example_sentence=e.example_sentence,
            )
            for e in art.expressions
        ],
    )


@router.patch("/{article_id}/read")
def update_read_state(article_id: int, body: ReadStatePatch, db: Session = Depends(get_db)):
    art = db.query(Article).filter(Article.id == article_id).first()
    if art is None:
        raise HTTPException(status_code=404, detail="文章不存在")
    art.is_read = body.is_read
    db.commit()
    return {"id": art.id, "is_read": art.is_read}


@router.post("/evaluate-summary", response_model=SummaryEvaluateResponse)
def post_evaluate_summary(req: SummaryEvaluateRequest, db: Session = Depends(get_db)):
    if len(req.user_summary.strip()) < 8:
        raise HTTPException(status_code=400, detail="总结内容过短，请至少写完整的一两句话再提交评分。")
    try:
        return evaluate_article_summary(db, req)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"AI 批改失败: {exc}") from exc
