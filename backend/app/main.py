from contextlib import asynccontextmanager
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api import articles, editions, lookup, settings as settings_api, tts as tts_api
from app.config import get_settings
from app.db.database import init_db
from app.tasks.scheduler import start_scheduler, stop_scheduler

cfg = get_settings()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    start_scheduler()
    yield
    stop_scheduler()


app = FastAPI(
    title="KaoyanRead AI · 考研外刊智能精读工作台",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=cfg.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def passcode_guard(request: Request, call_next):
    """Optional single-user passcode protection when ACCESS_PASSCODE is configured in .env."""
    passcode = cfg.access_passcode.strip()
    if (
        passcode
        and request.url.path.startswith("/api/")
        and request.url.path != "/api/health"
        and request.url.path != "/api/tts"
        and request.method != "OPTIONS"
    ):
        provided = request.headers.get("X-Access-Passcode", "").strip()
        if provided != passcode:
            return JSONResponse(status_code=401, content={"detail": "需要个人访问口令"})
    return await call_next(request)


@app.get("/api/health")
def health():
    return {"status": "ok", "mode": "local_fastapi", "provider": cfg.llm_provider}


app.include_router(editions.router)
app.include_router(articles.router)
app.include_router(lookup.router)
app.include_router(settings_api.router)
app.include_router(tts_api.router)
