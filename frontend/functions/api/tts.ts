interface Env {
  ACCESS_PASSCODE?: string;
}

interface TTSRequestBody {
  text?: string;
  accent?: string;
}

function isAllowedOrigin(request: Request, env: Env): boolean {
  const url = new URL(request.url);
  const origin = request.headers.get('Origin') || '';
  const referer = request.headers.get('Referer') || '';
  const secFetchSite = request.headers.get('Sec-Fetch-Site') || '';

  // Same-origin browser requests are always allowed
  if (secFetchSite === 'same-origin') return true;
  if (origin && origin === url.origin) return true;
  if (referer) {
    try {
      if (new URL(referer).origin === url.origin) return true;
    } catch {
      // Invalid referrer; continue with the explicit passcode check.
    }
  }

  // Also allow authenticated API calls carrying the configured passcode
  const expectedPasscode = (env.ACCESS_PASSCODE || '').trim();
  if (expectedPasscode) {
    const provided = (request.headers.get('X-Access-Passcode') || '').trim();
    if (provided === expectedPasscode) return true;
  }

  return false;
}

async function fetchGoogleTTS(text: string, accent: 'en-US' | 'en-GB'): Promise<ArrayBuffer> {
  const q = encodeURIComponent(text);
  const urls = [
    `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=gtx&tl=${accent}&q=${q}`,
    `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${accent}&q=${q}`,
  ];

  let lastStatus = 502;
  for (const upstreamUrl of urls) {
    try {
      const resp = await fetch(upstreamUrl, {
        method: 'GET',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          Accept: 'audio/mpeg, audio/*;q=0.9, */*;q=0.8',
        },
        cf: {
          cacheEverything: true,
          cacheTtl: 86400,
        },
      } as RequestInit);

      lastStatus = resp.status;
      if (resp.ok) {
        const buf = await resp.arrayBuffer();
        if (buf.byteLength > 256) {
          return buf;
        }
      }
    } catch {
      // Try next upstream mirror
    }
  }
  throw new Error(`Upstream TTS returned HTTP ${lastStatus}`);
}

async function handleTTS(textRaw: string, accentRaw: string): Promise<Response> {
  const text = textRaw.replace(/\s+/g, ' ').trim();
  if (!text) {
    return new Response(JSON.stringify({ detail: '朗读文本不能为空' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }
  if (text.length > 220) {
    return new Response(JSON.stringify({ detail: '单次朗读片段不能超过 220 字符' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  const accent: 'en-US' | 'en-GB' = accentRaw === 'en-GB' ? 'en-GB' : 'en-US';

  try {
    const audioBuf = await fetchGoogleTTS(text, accent);
    return new Response(audioBuf, {
      status: 200,
      headers: {
        'Content-Type': 'audio/mpeg',
        'Cache-Control': 'public, max-age=86400',
        'X-TTS-Engine': 'cloud-mp3',
      },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({
        detail: `云端音频生成失败：${err instanceof Error ? err.message : String(err)}`,
      }),
      {
        status: 502,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      }
    );
  }
}

export async function onRequestPost(context: { request: Request; env: Env }): Promise<Response> {
  if (!isAllowedOrigin(context.request, context.env)) {
    return new Response(JSON.stringify({ detail: '禁止跨站调用音频接口' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  let body: TTSRequestBody;
  try {
    body = (await context.request.json()) as TTSRequestBody;
  } catch {
    return new Response(JSON.stringify({ detail: '请求体 JSON 格式错误' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  return handleTTS(body.text || '', body.accent || 'en-US');
}

export async function onRequestGet(context: { request: Request; env: Env }): Promise<Response> {
  if (!isAllowedOrigin(context.request, context.env)) {
    return new Response(JSON.stringify({ detail: '禁止跨站调用音频接口' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }
  const url = new URL(context.request.url);
  return handleTTS(url.searchParams.get('text') || '', url.searchParams.get('accent') || 'en-US');
}
