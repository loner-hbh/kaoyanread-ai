from fastapi import APIRouter
from app.config import get_settings
from app.services.dictionary import get_dictionary_service
from app.services.fetcher import DEFAULT_SOURCES
from app.services.llm_client import get_llm_provider

router = APIRouter(prefix="/api/settings", tags=["settings"])


@router.get("/status")
def get_system_status():
    settings = get_settings()
    provider = get_llm_provider()
    dict_svc = get_dictionary_service()

    return {
        "llm_provider": settings.llm_provider,
        "live_api_ready": provider.is_live_api_ready(),
        "active_model": (
            settings.gemini_model
            if settings.llm_provider == "gemini"
            else settings.deepseek_model
            if settings.llm_provider == "deepseek"
            else "Antigravity Local Collaboration"
        ),
        "default_exam_type": settings.default_exam_type,
        "passcode_enabled": bool(settings.access_passcode.strip()),
        "schedule": {
            "enabled": settings.scheduler_enabled,
            "prepare_time": f"{settings.schedule_prepare_hour:02d}:{settings.schedule_prepare_minute:02d}",
            "publish_time": f"{settings.schedule_publish_hour:02d}:{settings.schedule_publish_minute:02d}",
        },
        "dictionary": dict_svc.get_status(),
        "sources_count": len(DEFAULT_SOURCES),
        "sources": [
            {"name": s.name, "category": s.default_category, "url": s.url}
            for s in DEFAULT_SOURCES
        ],
    }
