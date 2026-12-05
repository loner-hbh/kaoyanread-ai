"""
Pluggable LLM Provider abstraction:
  - antigravity: Local Antigravity collaborative mode (default, 0 external API cost)
  - gemini:      Google AI Studio Free Tier (google-genai SDK, built-in RPM throttle & 429 backoff)
  - deepseek:    DeepSeek API / OpenAI-compatible SDK
"""
from __future__ import annotations

import json
import re
import time
from abc import ABC, abstractmethod
from typing import Any

from app.config import get_settings


def _extract_json_object(raw_text: str) -> dict[str, Any]:
    text = (raw_text or "").strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text)
        text = re.sub(r"\s*```$", "", text)
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        # Attempt to locate outermost JSON object
        start = text.find("{")
        end = text.rfind("}")
        if start != -1 and end != -1 and end > start:
            return json.loads(text[start : end + 1])
        raise


class BaseLLMProvider(ABC):
    name: str = "base"

    @abstractmethod
    def is_live_api_ready(self) -> bool:
        raise NotImplementedError

    @abstractmethod
    def complete_json(self, system_prompt: str, user_prompt: str, temperature: float = 0.2) -> dict[str, Any]:
        raise NotImplementedError


class AntigravityLocalProvider(BaseLLMProvider):
    """
    Local Antigravity collaboration mode.
    Daily editions are curated directly by Antigravity (or via `/schedule`) using the standard
    JSON handoff contract (`candidates/*.json` -> `editions/*.json` -> `import-edition`).
    """

    name = "antigravity"

    def is_live_api_ready(self) -> bool:
        return False

    def complete_json(self, system_prompt: str, user_prompt: str, temperature: float = 0.2) -> dict[str, Any]:
        raise RuntimeError(
            "当前为本地 Antigravity 协作模式（LLM_PROVIDER=antigravity），不调用外部付费 API。"
            "请由 Antigravity 生成今日刊 JSON 后执行 `python -m app.cli import-edition`，"
            "或在 .env 中切换 LLM_PROVIDER=gemini / deepseek。"
        )


class GeminiFreeTierProvider(BaseLLMProvider):
    """Google AI Studio Gemini API with RPM throttling and exponential backoff for Free Tier."""

    name = "gemini"

    def __init__(self, api_key: str, model: str, min_interval_sec: float = 6.0):
        self.api_key = api_key
        self.model = model
        self.min_interval_sec = min_interval_sec
        self._last_call_ts = 0.0

    def is_live_api_ready(self) -> bool:
        return bool(self.api_key.strip())

    def _throttle(self) -> None:
        elapsed = time.monotonic() - self._last_call_ts
        if elapsed < self.min_interval_sec:
            time.sleep(self.min_interval_sec - elapsed)
        self._last_call_ts = time.monotonic()

    def complete_json(self, system_prompt: str, user_prompt: str, temperature: float = 0.2) -> dict[str, Any]:
        if not self.is_live_api_ready():
            raise RuntimeError("GEMINI_API_KEY 未配置，请在 .env 中填入 Google AI Studio 免费密钥。")

        from google import genai
        from google.genai import types

        client = genai.Client(api_key=self.api_key)
        last_exc: Exception | None = None

        for attempt in range(4):
            self._throttle()
            try:
                resp = client.models.generate_content(
                    model=self.model,
                    contents=user_prompt,
                    config=types.GenerateContentConfig(
                        system_instruction=system_prompt,
                        temperature=temperature,
                        response_mime_type="application/json",
                    ),
                )
                return _extract_json_object(resp.text or "{}")
            except Exception as exc:
                last_exc = exc
                msg = str(exc).lower()
                if "429" in msg or "quota" in msg or "rate" in msg or "resource_exhausted" in msg:
                    wait_s = min(60, 10 * (2**attempt))
                    time.sleep(wait_s)
                    continue
                if attempt < 2:
                    time.sleep(3)
                    continue
                raise
        raise RuntimeError(f"Gemini API 请求失败: {last_exc}")


class DeepSeekProvider(BaseLLMProvider):
    """DeepSeek / OpenAI-compatible JSON provider."""

    name = "deepseek"

    def __init__(self, api_key: str, base_url: str, model: str):
        self.api_key = api_key
        self.base_url = base_url
        self.model = model

    def is_live_api_ready(self) -> bool:
        return bool(self.api_key.strip())

    def complete_json(self, system_prompt: str, user_prompt: str, temperature: float = 0.2) -> dict[str, Any]:
        if not self.is_live_api_ready():
            raise RuntimeError("DEEPSEEK_API_KEY 未配置，请在 .env 中填入密钥。")

        from openai import OpenAI

        client = OpenAI(api_key=self.api_key, base_url=self.base_url)
        last_exc: Exception | None = None

        for attempt in range(3):
            try:
                resp = client.chat.completions.create(
                    model=self.model,
                    temperature=temperature,
                    response_format={"type": "json_object"},
                    messages=[
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_prompt},
                    ],
                )
                content = resp.choices[0].message.content or "{}"
                return _extract_json_object(content)
            except Exception as exc:
                last_exc = exc
                time.sleep(3 * (attempt + 1))
        raise RuntimeError(f"DeepSeek API 请求失败: {last_exc}")


def get_llm_provider() -> BaseLLMProvider:
    settings = get_settings()
    if settings.llm_provider == "gemini":
        return GeminiFreeTierProvider(
            api_key=settings.gemini_api_key,
            model=settings.gemini_model,
            min_interval_sec=settings.gemini_request_interval_sec,
        )
    if settings.llm_provider == "deepseek":
        return DeepSeekProvider(
            api_key=settings.deepseek_api_key,
            base_url=settings.deepseek_base_url,
            model=settings.deepseek_model,
        )
    return AntigravityLocalProvider()
