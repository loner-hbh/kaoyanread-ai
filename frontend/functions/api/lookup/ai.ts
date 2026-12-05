interface Env {
  LLM_PROVIDER?: string;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  DEEPSEEK_API_KEY?: string;
  DEEPSEEK_BASE_URL?: string;
  DEEPSEEK_MODEL?: string;
  ACCESS_PASSCODE?: string;
}

interface AILookupBody {
  text: string;
  context_sentence?: string;
  paragraph_text?: string;
  paragraph_zh_fallback?: string;
  article_id?: number;
  paragraph_seq?: number;
  exam_type?: number;
}

function classifySelection(text: string): 'word' | 'phrase' | 'sentence' {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length <= 1) return 'word';
  if (words.length <= 5) return 'phrase';
  return 'sentence';
}

function extractJson(raw: string): Record<string, unknown> {
  let s = raw.trim();
  if (s.startsWith('```')) {
    s = s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  }
  try {
    return JSON.parse(s) as Record<string, unknown>;
  } catch {
    const start = s.indexOf('{');
    const end = s.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(s.slice(start, end + 1)) as Record<string, unknown>;
    }
    throw new Error('Model did not return valid JSON');
  }
}

export async function onRequestPost(context: { request: Request; env: Env }): Promise<Response> {
  const env = context.env;
  const expectedPasscode = (env.ACCESS_PASSCODE || '').trim();
  if (expectedPasscode) {
    const provided = (context.request.headers.get('X-Access-Passcode') || '').trim();
    if (provided !== expectedPasscode) {
      return new Response(JSON.stringify({ detail: '需要个人访问口令' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    }
  }

  let body: AILookupBody;
  try {
    body = (await context.request.json()) as AILookupBody;
  } catch {
    return new Response(JSON.stringify({ detail: '请求体 JSON 格式错误' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  const text = (body.text || '').trim();
  if (!text) {
    return new Response(JSON.stringify({ detail: '划选文本不能为空' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  const lookupType = classifySelection(text);
  const examName = body.exam_type === 2 ? '考研英语（二）' : '考研英语（一）';
  const contextStr = (body.context_sentence || body.paragraph_text || '').trim();
  const provider =
    (env.LLM_PROVIDER || '').trim() ||
    (env.GEMINI_API_KEY ? 'gemini' : env.DEEPSEEK_API_KEY ? 'deepseek' : 'antigravity');

  const geminiKey = (env.GEMINI_API_KEY || '').trim();
  const deepseekKey = (env.DEEPSEEK_API_KEY || '').trim();
  const canCallGemini = provider === 'gemini' && Boolean(geminiKey);
  const canCallDeepSeek = provider === 'deepseek' && Boolean(deepseekKey);

  if (!canCallGemini && !canCallDeepSeek) {
    const promptForAgy =
      `请以${examName}教研老师视角精解以下划选内容：\n` +
      `- 划选内容：${text}\n` +
      `- 所在语境：${contextStr}\n` +
      `请指出：1) 在本句中的精准语境含义（若有熟词僻义请重点提示）；2) 语法结构与主干拆解；3) 考研阅读/写作迁移用法。`;

    return new Response(
      JSON.stringify({
        query: text,
        lookup_type: lookupType,
        mode: 'antigravity_assist',
        provider: 'cloud_static',
        meaning_zh: '',
        literal_zh: '',
        is_polysemy: false,
        polysemy_note: '',
        grammar_note: '',
        exam_tip: '在 Cloudflare Pages 环境变量中填入免费 GEMINI_API_KEY 即可开启 iPad 实时 AI 精解。',
        paragraph_zh_fallback: body.paragraph_zh_fallback || '',
        antigravity_prompt: promptForAgy,
      }),
      { headers: { 'Content-Type': 'application/json; charset=utf-8' } }
    );
  }

  const systemPrompt = `你是一位资深${examName}教研名师。请结合上下文，对用户划选的英文词/短语/长难句给出简洁精准的考研级解析。严格返回 JSON 格式。`;
  const userPrompt = `划选类型：${lookupType}
划选文本：${text}
所在语境：${contextStr}

请返回严格 JSON：
{
  "meaning_zh": "在当前语境下最准确流畅的中文释义/意译",
  "literal_zh": "偏直译（若为短语或长句，帮助看清结构；单词可留空）",
  "is_polysemy": false,
  "polysemy_note": "若存在考研常考熟词僻义，请点明常见义 vs 本文义；否则留空",
  "grammar_note": "词性/搭配或句法主干简析（1-2句话）",
  "exam_tip": "一句话考研阅读或写作应用提示"
}`;

  try {
    let aiData: Record<string, unknown>;

    if (canCallGemini) {
      const model = (env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim();
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(geminiKey)}`;
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig: {
            temperature: 0.15,
            responseMimeType: 'application/json',
          },
        }),
      });
      if (!resp.ok) {
        const errText = await resp.text();
        throw new Error(`Gemini HTTP ${resp.status}: ${errText.slice(0, 200)}`);
      }
      const json = (await resp.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
      aiData = extractJson(rawText);
    } else {
      const baseUrl = (env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com').replace(/\/$/, '');
      const model = (env.DEEPSEEK_MODEL || 'deepseek-chat').trim();
      const resp = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${deepseekKey}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0.15,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
      });
      if (!resp.ok) {
        const errText = await resp.text();
        throw new Error(`DeepSeek HTTP ${resp.status}: ${errText.slice(0, 200)}`);
      }
      const json = (await resp.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const rawText = json.choices?.[0]?.message?.content || '{}';
      aiData = extractJson(rawText);
    }

    return new Response(
      JSON.stringify({
        query: text,
        lookup_type: lookupType,
        mode: 'ai_live',
        provider,
        meaning_zh: String(aiData.meaning_zh || ''),
        literal_zh: String(aiData.literal_zh || ''),
        is_polysemy: Boolean(aiData.is_polysemy),
        polysemy_note: String(aiData.polysemy_note || ''),
        grammar_note: String(aiData.grammar_note || ''),
        exam_tip: String(aiData.exam_tip || ''),
        paragraph_zh_fallback: body.paragraph_zh_fallback || '',
        antigravity_prompt: '',
      }),
      { headers: { 'Content-Type': 'application/json; charset=utf-8' } }
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return new Response(JSON.stringify({ detail: `云端 AI 精解失败: ${msg}` }), {
      status: 502,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }
}
