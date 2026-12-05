interface Env {
  LLM_PROVIDER?: string;
  GEMINI_API_KEY?: string;
  DEEPSEEK_API_KEY?: string;
}

export async function onRequestGet(context: { env: Env }): Promise<Response> {
  const provider =
    context.env.LLM_PROVIDER ||
    (context.env.GEMINI_API_KEY ? 'gemini' : context.env.DEEPSEEK_API_KEY ? 'deepseek' : 'antigravity');

  return new Response(
    JSON.stringify({
      status: 'ok',
      mode: 'cloudflare_static',
      provider,
    }),
    {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    }
  );
}
