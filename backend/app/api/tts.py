from urllib.parse import quote

import httpx
from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel

router = APIRouter(prefix="/api", tags=["tts"])


class TTSPayload(BaseModel):
    text: str
    accent: str = "en-US"


async def _fetch_tts_mp3(text: str, accent: str) -> bytes:
    cleaned = " ".join(text.split()).strip()
    if not cleaned:
        raise HTTPException(status_code=400, detail="朗读文本不能为空")
    if len(cleaned) > 220:
        raise HTTPException(status_code=400, detail="单次朗读片段不能超过 220 字符")

    tl = "en-GB" if accent == "en-GB" else "en-US"
    q = quote(cleaned)
    urls = [
        f"https://translate.googleapis.com/translate_tts?ie=UTF-8&client=gtx&tl={tl}&q={q}",
        f"https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl={tl}&q={q}",
    ]
    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
            "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
        ),
        "Accept": "audio/mpeg, audio/*;q=0.9, */*;q=0.8",
    }

    last_err = "upstream unavailable"
    async with httpx.AsyncClient(timeout=10.0, follow_redirects=True) as client:
        for url in urls:
            try:
                resp = await client.get(url, headers=headers)
                if resp.status_code == 200 and len(resp.content) > 256:
                    return resp.content
                last_err = f"HTTP {resp.status_code}"
            except Exception as exc:  # noqa: BLE001
                last_err = str(exc)

    raise HTTPException(status_code=502, detail=f"云端音频生成失败：{last_err}")


@router.post("/tts")
async def tts_post(payload: TTSPayload):
    audio_bytes = await _fetch_tts_mp3(payload.text, payload.accent)
    return Response(
        content=audio_bytes,
        media_type="audio/mpeg",
        headers={"Cache-Control": "public, max-age=86400", "X-TTS-Engine": "cloud-mp3"},
    )


@router.get("/tts")
async def tts_get(
    text: str = Query(..., min_length=1, max_length=220),
    accent: str = Query("en-US"),
):
    audio_bytes = await _fetch_tts_mp3(text, accent)
    return Response(
        content=audio_bytes,
        media_type="audio/mpeg",
        headers={"Cache-Control": "public, max-age=86400", "X-TTS-Engine": "cloud-mp3"},
    )
