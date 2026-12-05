interface Env {
  LLM_PROVIDER?: string;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  DEEPSEEK_API_KEY?: string;
  DEEPSEEK_BASE_URL?: string;
  DEEPSEEK_MODEL?: string;
  ACCESS_PASSCODE?: string;
}

interface SummaryEvaluateBody {
  article_id?: number;
  article_title?: string;
  article_text?: string;
  structure_summary?: string;
  article_vocab?: string[];
  article_expressions?: string[];
  user_summary: string;
  summary_lang?: 'auto' | 'zh' | 'en';
  exam_type?: number;
}

function detectLanguage(text: string, hint?: string): 'zh' | 'en' {
  if (hint === 'zh' || hint === 'en') return hint;
  const zhCount = (text.match(/[\u4e00-\u9fff]/g) || []).length;
  const enWords = (text.match(/\b[A-Za-z]{2,}\b/g) || []).length;
  return enWords >= Math.max(6, zhCount * 2) ? 'en' : 'zh';
}

function bandFromScore(score: number): string {
  if (score >= 88) return '考研一档（优秀）';
  if (score >= 75) return '考研二档（良好）';
  if (score >= 60) return '考研三档（及格·有明显提升空间）';
  return '考研四档（未达标·需重点复盘）';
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

  let body: SummaryEvaluateBody;
  try {
    body = (await context.request.json()) as SummaryEvaluateBody;
  } catch {
    return new Response(JSON.stringify({ detail: '请求体 JSON 格式错误' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  const summaryText = (body.user_summary || '').trim();
  if (summaryText.length < 8) {
    return new Response(JSON.stringify({ detail: '总结内容过短，请至少写完整的一两句话再提交评分。' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  const lang = detectLanguage(summaryText, body.summary_lang);
  const examName = body.exam_type === 2 ? '考研英语（二）' : '考研英语（一）';
  const title = (body.article_title || '').trim();
  const articleExcerpt = (body.article_text || '').trim().slice(0, 4500);
  const structureSummary = (body.structure_summary || '').trim();
  const vocabStr = (body.article_vocab || []).slice(0, 14).join(', ');
  const exprStr = (body.article_expressions || []).slice(0, 8).join(', ');

  const userPrompt =
    lang === 'zh'
      ? `你是极其严谨的${examName}阅卷组教研专家。请严格按考研阅读理解主旨题标准，对学生提交的【中文文章大意总结】进行客观、克制打分（切忌虚高给分；普通合格总结应在 65-78 分，漏掉核心转折或误判作者态度须严扣分，90 分以上仅给几乎无懈可击的总结）。

评分维度（满分 100）：
1. 主旨与核心论点准确度（满分 40）
2. 关键论据与行文转折覆盖度（满分 35）
3. 作者态度把握与客观性（满分 25，严查脑补/过度推断/以偏概全）

文章标题：${title}
行文脉络参考：${structureSummary}
英文原文：
${articleExcerpt}

学生提交的中文总结：
${summaryText}

请严格返回如下 JSON：
{
  "overall_score": 74,
  "overall_comment": "2-3句直指核心问题的专业总评",
  "dimension_scores": [
    {"name": "主旨与核心论点", "score": 30, "max_score": 40, "comment": "精准指出得分与扣分点"},
    {"name": "关键论据与逻辑转折", "score": 25, "max_score": 35, "comment": "..."},
    {"name": "作者态度与客观性", "score": 19, "max_score": 25, "comment": "..."}
  ],
  "strengths": ["准确抓住的要点1"],
  "missing_points": ["漏掉的关键转折或论据1"],
  "misunderstandings": ["过度推断或理解偏差（若无则返回空数组）"],
  "model_answer": "一段100-150字的考研满分示范中文大意总结"
}`
      : `你是极其严谨的${examName}阅卷组核心教研专家。请严格对标考研阅卷标准，对学生提交的【英文文章大意总结】进行双维度（阅读理解 + 英语写作）严苛精批，直指所有语法、搭配、中式英语和主旨偏差硬伤（给分务必克制：有明显语法错误一般不超过 75 分，主旨残缺且语法较多在 55-68 分，90+ 仅授予接近母语学术水准且主旨精准的佳作）。

评分维度（满分 100）：
1. 内容准确与主旨完整（满分 35）：主旨、核心转折、作者立场是否准确无脑补。
2. 语法精准度（满分 25）：严查主谓一致、时态语态、冠词单复数、从句引导词、非谓语、中式直译（Chinglish）。
3. 词汇质量与本文表达迁移（满分 20）：指出低级重复词，优先结合本文刚学过的词汇/地道表达给出升级替换。
4. 句式多样性与衔接连贯（满分 20）：评估句子结构层次与逻辑衔接词。

文章标题：${title}
行文脉络参考：${structureSummary}
本文核心考研词：${vocabStr}
本文地道表达：${exprStr}
英文原文：
${articleExcerpt}

学生提交的英文总结：
${summaryText}

请严格返回如下 JSON：
{
  "overall_score": 71,
  "overall_comment": "2-3句直指核心短板的专业教研总评",
  "dimension_scores": [
    {"name": "内容与主旨准确度", "score": 26, "max_score": 35, "comment": "..."},
    {"name": "语法精准度", "score": 17, "max_score": 25, "comment": "..."},
    {"name": "词汇与本文表达迁移", "score": 14, "max_score": 20, "comment": "..."},
    {"name": "句式与逻辑衔接", "score": 14, "max_score": 20, "comment": "..."}
  ],
  "strengths": ["亮点1"],
  "missing_points": ["漏掉的核心论点或转折1"],
  "misunderstandings": ["理解偏差或过度推断（若无则空数组）"],
  "grammar_issues": [
    {
      "original": "学生原句中的错误片段",
      "corrected": "地道正确的修改表达",
      "issue_type": "主谓一致 / 时态语态 / 中式英语 / 冠词搭配 / 从句结构 等",
      "explanation": "清晰指出考研语法考点与扣分原因"
    }
  ],
  "vocab_upgrades": [
    {
      "used": "学生用到的平庸/低级表达",
      "suggested": "更高级的考研替换词或本文地道表达",
      "from_article": true,
      "reason": "说明替换后如何提升得分档次"
    }
  ],
  "polished_version": "基于学生原稿思路修正语法并微调升级后的高分改写版（英文）",
  "model_answer": "一篇80-110词的考研英语满分示范英文摘要（自然融入本文高分表达）"
}`;

  const provider =
    (env.LLM_PROVIDER || '').trim() ||
    (env.GEMINI_API_KEY ? 'gemini' : env.DEEPSEEK_API_KEY ? 'deepseek' : 'antigravity');
  const geminiKey = (env.GEMINI_API_KEY || '').trim();
  const deepseekKey = (env.DEEPSEEK_API_KEY || '').trim();
  const canCallGemini = provider === 'gemini' && Boolean(geminiKey);
  const canCallDeepSeek = provider === 'deepseek' && Boolean(deepseekKey);

  if (!canCallGemini && !canCallDeepSeek) {
    return new Response(
      JSON.stringify({
        mode: 'antigravity_assist',
        provider: 'cloud_static',
        language_detected: lang,
        overall_score: 0,
        kaoyan_band: '未配置在线 API Key',
        overall_comment: '在 Cloudflare Pages 环境变量填入免费 GEMINI_API_KEY 即可启用在线 AI 严苛批改，或复制下方指令发给 Antigravity。',
        dimension_scores: [],
        strengths: [],
        missing_points: [],
        misunderstandings: [],
        grammar_issues: [],
        vocab_upgrades: [],
        polished_version: '',
        model_answer: '',
        antigravity_prompt: userPrompt,
      }),
      { headers: { 'Content-Type': 'application/json; charset=utf-8' } }
    );
  }

  const systemPrompt = `你是权威且极其严格的${examName}阅卷与教研专家。你必须严格按照要求返回合法 JSON，评分克制真实，切忌泛泛夸奖。`;

  try {
    let data: Record<string, unknown>;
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
        throw new Error(`Gemini HTTP ${resp.status}: ${errText.slice(0, 220)}`);
      }
      const json = (await resp.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      data = extractJson(json.candidates?.[0]?.content?.parts?.[0]?.text || '{}');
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
        throw new Error(`DeepSeek HTTP ${resp.status}: ${errText.slice(0, 220)}`);
      }
      const json = (await resp.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      data = extractJson(json.choices?.[0]?.message?.content || '{}');
    }

    const score = Math.max(0, Math.min(100, Number(data.overall_score) || 0));
    return new Response(
      JSON.stringify({
        mode: 'ai_live',
        provider,
        language_detected: lang,
        overall_score: score,
        kaoyan_band: bandFromScore(score),
        overall_comment: String(data.overall_comment || ''),
        dimension_scores: Array.isArray(data.dimension_scores) ? data.dimension_scores : [],
        strengths: Array.isArray(data.strengths) ? data.strengths : [],
        missing_points: Array.isArray(data.missing_points) ? data.missing_points : [],
        misunderstandings: Array.isArray(data.misunderstandings) ? data.misunderstandings : [],
        grammar_issues: Array.isArray(data.grammar_issues) ? data.grammar_issues : [],
        vocab_upgrades: Array.isArray(data.vocab_upgrades) ? data.vocab_upgrades : [],
        polished_version: String(data.polished_version || ''),
        model_answer: String(data.model_answer || ''),
        antigravity_prompt: '',
      }),
      { headers: { 'Content-Type': 'application/json; charset=utf-8' } }
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return new Response(JSON.stringify({ detail: `AI 批改失败: ${msg}` }), {
      status: 502,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }
}
