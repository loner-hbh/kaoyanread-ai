interface Env {
  LLM_PROVIDER?: string;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  DEEPSEEK_API_KEY?: string;
  DEEPSEEK_MODEL?: string;
  ACCESS_PASSCODE?: string;
}

function checkPasscode(request: Request, env: Env): Response | null {
  const expected = (env.ACCESS_PASSCODE || '').trim();
  if (!expected) return null;
  const provided = (request.headers.get('X-Access-Passcode') || '').trim();
  if (provided !== expected) {
    return new Response(JSON.stringify({ detail: '需要个人访问口令' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }
  return null;
}

export async function onRequestGet(context: { request: Request; env: Env }): Promise<Response> {
  const denied = checkPasscode(context.request, context.env);
  if (denied) return denied;

  const env = context.env;
  const provider =
    (env.LLM_PROVIDER || '').trim() ||
    (env.GEMINI_API_KEY ? 'gemini' : env.DEEPSEEK_API_KEY ? 'deepseek' : 'antigravity');

  const geminiModel = env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  const deepseekModel = env.DEEPSEEK_MODEL || 'deepseek-chat';
  const liveReady =
    (provider === 'gemini' && Boolean(env.GEMINI_API_KEY?.trim())) ||
    (provider === 'deepseek' && Boolean(env.DEEPSEEK_API_KEY?.trim()));

  const body = {
    llm_provider: provider,
    live_api_ready: liveReady,
    active_model:
      provider === 'gemini'
        ? `${geminiModel} (Cloudflare 云端)`
        : provider === 'deepseek'
        ? `${deepseekModel} (Cloudflare 云端)`
        : 'Cloudflare 静态刊物模式',
    default_exam_type: 1,
    passcode_enabled: Boolean((env.ACCESS_PASSCODE || '').trim()),
    schedule: {
      enabled: false,
      prepare_time: '—',
      publish_time: '—',
    },
    dictionary: {
      sqlite_ecdict: {
        available: false,
        entries: 0,
        forms: 0,
        kaoyan_entries: 0,
      },
      mdx_extension: {
        available: false,
        detected_files: [],
        directory: '云端静态模式（使用内嵌 ECDICT 当期词典切片）',
      },
    },
    sources_count: 12,
    sources: [
      { name: 'The Guardian · Opinion', category: '社会文化', url: 'https://www.theguardian.com' },
      { name: 'The Conversation', category: '社会文化', url: 'https://theconversation.com' },
      { name: 'Aeon Essays', category: '社会文化', url: 'https://aeon.co' },
      { name: 'MIT Technology Review', category: '科技', url: 'https://www.technologyreview.com' },
      { name: 'Nature News', category: '教育医疗', url: 'https://www.nature.com' },
      { name: 'NPR · Business & Health', category: '经济', url: 'https://www.npr.org' },
      { name: 'ScienceDaily', category: '科技', url: 'https://www.sciencedaily.com' },
    ],
  };

  return new Response(JSON.stringify(body), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}
