import os
from pathlib import Path
from functools import lru_cache
from typing import Literal
from pydantic_settings import BaseSettings, SettingsConfigDict


PROJECT_ROOT = Path(__file__).resolve().parents[2]
USER_ROOT = Path(os.environ.get("KAOYANREAD_HOME", PROJECT_ROOT))
DATA_DIR = USER_ROOT / "data"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(USER_ROOT / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # LLM Provider
    llm_provider: Literal["antigravity", "gemini", "deepseek"] = "antigravity"

    # Gemini (Google AI Studio Free Tier)
    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.5-flash-lite"
    gemini_request_interval_sec: float = 6.0

    # DeepSeek (OpenAI compatible)
    deepseek_api_key: str = ""
    deepseek_base_url: str = "https://api.deepseek.com"
    deepseek_model: str = "deepseek-chat"

    # Scheduler
    scheduler_enabled: bool = False
    schedule_prepare_hour: int = 6
    schedule_prepare_minute: int = 30
    schedule_publish_hour: int = 8
    schedule_publish_minute: int = 0

    # App defaults
    default_exam_type: int = 1
    access_passcode: str = ""

    # Server
    backend_host: str = "127.0.0.1"
    backend_port: int = 8000
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    # Paths
    @property
    def data_dir(self) -> Path:
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        return DATA_DIR

    @property
    def main_db_path(self) -> Path:
        return self.data_dir / "kaoyan_read.db"

    @property
    def dict_db_path(self) -> Path:
        return self.data_dir / "dict.db"

    @property
    def candidates_dir(self) -> Path:
        p = self.data_dir / "candidates"
        p.mkdir(parents=True, exist_ok=True)
        return p

    @property
    def editions_dir(self) -> Path:
        p = self.data_dir / "editions"
        p.mkdir(parents=True, exist_ok=True)
        return p

    @property
    def dictionaries_dir(self) -> Path:
        p = self.data_dir / "dictionaries"
        p.mkdir(parents=True, exist_ok=True)
        return p

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
