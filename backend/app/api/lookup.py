from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.db.database import get_db
from app.schemas.edition import (
    AILookupRequest,
    AILookupResponse,
    LocalLookupRequest,
    LocalLookupResponse,
)
from app.services.lookup_service import lookup_ai, lookup_local

router = APIRouter(prefix="/api/lookup", tags=["lookup"])


@router.post("/local", response_model=LocalLookupResponse)
def post_local_lookup(req: LocalLookupRequest, db: Session = Depends(get_db)):
    if not req.text.strip():
        raise HTTPException(status_code=400, detail="查询词不能为空")
    return lookup_local(db, req)


@router.post("/ai", response_model=AILookupResponse)
def post_ai_lookup(req: AILookupRequest, db: Session = Depends(get_db)):
    if not req.text.strip():
        raise HTTPException(status_code=400, detail="划选文本不能为空")
    try:
        return lookup_ai(db, req)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"AI 精解请求失败: {exc}") from exc
