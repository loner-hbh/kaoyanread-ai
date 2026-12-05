import { sampleReader } from '../portable';
import type {
  AILookupResult,
  ArticleDetail,
  ArticleSummary,
  EditionDetail,
  EditionSummary,
  ExamType,
  ExpressionItem,
  JobStatus,
  LocalLookupResult,
  ParagraphItem,
  SummaryEvaluateResult,
  SystemStatus,
  VocabItem,
} from '../types';

const PASSCODE_STORAGE_KEY = 'kaoyanread_passcode';
const READ_URLS_STORAGE_KEY = 'kaoyanread_read_urls';
const AI_CACHE_STORAGE_KEY = 'kaoyanread_ai_cache_v1';

type RuntimeMode = 'local_fastapi' | 'cloud_static';

interface StaticLexiconEntry {
  ph?: string;
  pos?: string;
  zh?: string;
  en?: string;
  ky?: boolean;
  rf?: number;
  cf?: string;
  el?: string;
}

interface StaticArticleRaw {
  id: number;
  display_order: number;
  title: string;
  title_zh: string;
  source_name: string;
  source_url: string;
  published_source_at: string | null;
  category: string;
  tier: string;
  word_count: number;
  read_minutes: number;
  fit_exam1: number;
  fit_exam2: number;
  difficulty: number;
  editorial_note: string;
  full_translation: string;
  structure_summary: string;
  paragraphs: ParagraphItem[];
  vocab_items: VocabItem[];
  expressions: ExpressionItem[];
}

interface StaticEditionRaw {
  edition_date: string;
  status: string;
  provider_used: string;
  article_count: number;
  source_fetched_count: number;
  published_at: string | null;
  articles: StaticArticleRaw[];
  word_lexicon?: {
    source?: string;
    lemmas: Record<string, string>;
    entries: Record<string, StaticLexiconEntry>;
  };
}

interface StaticIndexRaw {
  updated_at: string;
  editions: EditionSummary[];
}

let detectedModePromise: Promise<RuntimeMode> | null = null;
const staticEditionCache = new Map<string, StaticEditionRaw>();
const staticArticleIndex = new Map<number, { editionDate: string; article: StaticArticleRaw }>();

export function getSavedPasscode(): string {
  return localStorage.getItem(PASSCODE_STORAGE_KEY) || '';
}

export function setSavedPasscode(code: string): void {
  localStorage.setItem(PASSCODE_STORAGE_KEY, code.trim());
}

function loadReadUrlSet(): Set<string> {
  try {
    const raw = localStorage.getItem(READ_URLS_STORAGE_KEY);
    if (!raw) return new Set();
    return new Set(JSON.parse(raw) as string[]);
  } catch {
    return new Set();
  }
}

function saveReadUrlSet(set: Set<string>): void {
  try {
    localStorage.setItem(READ_URLS_STORAGE_KEY, JSON.stringify(Array.from(set)));
  } catch {
    // ignore storage quota
  }
}

function loadAICache(): Record<string, AILookupResult> {
  try {
    const raw = localStorage.getItem(AI_CACHE_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, AILookupResult>;
  } catch {
    return {};
  }
}

function saveAICacheEntry(key: string, val: AILookupResult): void {
  try {
    const cache = loadAICache();
    const keys = Object.keys(cache);
    if (keys.length > 200) {
      delete cache[keys[0]];
    }
    cache[key] = val;
    localStorage.setItem(AI_CACHE_STORAGE_KEY, JSON.stringify(cache));
  } catch {
    // ignore
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init?.headers as Record<string, string> | undefined),
  };
  const passcode = getSavedPasscode();
  if (passcode) {
    headers['X-Access-Passcode'] = passcode;
  }

  const res = await fetch(path, { ...init, headers });
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const errBody = await res.json();
      if (errBody?.detail) detail = String(errBody.detail);
    } catch {
      // ignore
    }
    throw new Error(detail);
  }
  return (await res.json()) as T;
}

async function detectRuntimeMode(): Promise<RuntimeMode> {
  if (sampleReader) return 'cloud_static';
  if (!detectedModePromise) {
    detectedModePromise = (async () => {
      try {
        const res = await fetch('/api/health', { cache: 'no-store' });
        if (res.ok) {
          const ct = res.headers.get('content-type') || '';
          if (ct.includes('application/json')) {
            const data = (await res.json()) as { mode?: string };
            if (data.mode === 'local_fastapi') {
              return 'local_fastapi';
            }
          }
        }
      } catch {
        // fall back to static cloud mode
      }
      return 'cloud_static';
    })();
  }
  return detectedModePromise;
}

async function fetchStaticIndex(bustCache = false): Promise<EditionSummary[]> {
  const url = bustCache
    ? `/static-editions/index.json?t=${Date.now()}`
    : '/static-editions/index.json';
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) return [];
  const data = (await res.json()) as StaticIndexRaw;
  return (data.editions || []).map((ed, idx) => ({
    id: ed.id ?? idx + 1,
    edition_date: ed.edition_date,
    status: ed.status || 'published',
    provider_used: ed.provider_used || 'antigravity',
    article_count: ed.article_count ?? 0,
    source_fetched_count: ed.source_fetched_count ?? 0,
    published_at: ed.published_at ?? null,
  }));
}

async function fetchStaticEditionRaw(date: string, bustCache = false): Promise<StaticEditionRaw> {
  if (!bustCache) {
    const cached = staticEditionCache.get(date);
    if (cached) return cached;
  }
  const baseUrl = `/static-editions/${encodeURIComponent(date)}.json`;
  const url = bustCache ? `${baseUrl}?t=${Date.now()}` : baseUrl;
  const res = await fetch(url, {
    cache: bustCache ? 'no-store' : 'no-cache',
  });
  if (!res.ok) {
    throw new Error(`未找到 ${date} 期次静态刊物`);
  }
  const raw = (await res.json()) as StaticEditionRaw;
  // Assign stable numeric IDs if missing and index all articles
  const dateSeed = Number(date.replace(/-/g, '')) || 1;
  raw.articles.forEach((art, idx) => {
    if (!art.id) {
      art.id = dateSeed * 100 + idx + 1;
    }
    staticArticleIndex.set(art.id, { editionDate: date, article: art });
  });
  staticEditionCache.set(date, raw);
  return raw;
}

function formatStaticEditionDetail(raw: StaticEditionRaw, examType: ExamType): EditionDetail {
  const readUrls = loadReadUrlSet();
  const sorted = [...raw.articles].sort((a, b) => {
    const tierRankA = a.tier === 'intensive' ? 0 : 1;
    const tierRankB = b.tier === 'intensive' ? 0 : 1;
    if (tierRankA !== tierRankB) return tierRankA - tierRankB;
    const fitA = examType === 1 ? a.fit_exam1 : a.fit_exam2;
    const fitB = examType === 1 ? b.fit_exam1 : b.fit_exam2;
    if (fitA !== fitB) return fitB - fitA;
    return a.display_order - b.display_order;
  });

  const summaries: ArticleSummary[] = sorted.map((a) => ({
    id: a.id,
    display_order: a.display_order,
    title: a.title,
    title_zh: a.title_zh,
    source_name: a.source_name,
    source_url: a.source_url,
    published_source_at: a.published_source_at,
    category: a.category,
    tier: a.tier,
    word_count: a.word_count,
    read_minutes: a.read_minutes,
    fit_exam1: a.fit_exam1,
    fit_exam2: a.fit_exam2,
    difficulty: a.difficulty,
    editorial_note: a.editorial_note,
    is_read: readUrls.has(a.source_url),
    vocab_count: a.vocab_items?.length ?? 0,
    expression_count: a.expressions?.length ?? 0,
  }));

  return {
    id: 1,
    edition_date: raw.edition_date,
    status: raw.status || 'published',
    provider_used: raw.provider_used || 'antigravity',
    article_count: raw.article_count ?? summaries.length,
    source_fetched_count: raw.source_fetched_count ?? 0,
    published_at: raw.published_at ?? null,
    articles: summaries,
  };
}

function staticFallbackStatus(): SystemStatus {
  return {
    llm_provider: 'cloud_static',
    live_api_ready: false,
    active_model: 'Cloudflare 静态刊物模式',
    default_exam_type: 1,
    passcode_enabled: false,
    schedule: { enabled: false, prepare_time: '—', publish_time: '—' },
    dictionary: {
      sqlite_ecdict: { available: false, entries: 0, forms: 0, kaoyan_entries: 0 },
      mdx_extension: { available: false, detected_files: [], directory: '云端静态内嵌词典切片' },
    },
    sources_count: 12,
    sources: [],
  };
}

function lookupStaticLocal(payload: {
  text: string;
  article_id?: number;
  paragraph_seq?: number;
}): LocalLookupResult {
  const cleaned = payload.text
    .trim()
    .replace(/[^a-zA-Z\-']/g, '')
    .replace(/^['-]+|['-]+$/g, '')
    .toLowerCase();

  let edition: StaticEditionRaw | undefined;
  let article: StaticArticleRaw | undefined;
  if (payload.article_id !== undefined) {
    const slot = staticArticleIndex.get(payload.article_id);
    if (slot) {
      article = slot.article;
      edition = staticEditionCache.get(slot.editionDate);
    }
  }
  if (!edition) {
    edition = staticEditionCache.values().next().value;
  }

  const lex = edition?.word_lexicon;
  let lemma = cleaned;
  let entry: StaticLexiconEntry | undefined;

  if (lex && cleaned) {
    const mapped = lex.lemmas?.[cleaned];
    if (mapped && lex.entries?.[mapped]) {
      lemma = mapped;
      entry = lex.entries[mapped];
    } else if (lex.entries?.[cleaned]) {
      lemma = cleaned;
      entry = lex.entries[cleaned];
    } else {
      // Quick client-side morphological fallback
      const guesses = [
        cleaned.endsWith('ies') ? `${cleaned.slice(0, -3)}y` : '',
        cleaned.endsWith('es') ? cleaned.slice(0, -2) : '',
        cleaned.endsWith('s') ? cleaned.slice(0, -1) : '',
        cleaned.endsWith('ed') ? cleaned.slice(0, -2) : '',
        cleaned.endsWith('ed') ? `${cleaned.slice(0, -2)}e` : '',
        cleaned.endsWith('ing') ? cleaned.slice(0, -3) : '',
        cleaned.endsWith('ing') ? `${cleaned.slice(0, -3)}e` : '',
      ].filter(Boolean);
      for (const g of guesses) {
        if (lex.entries?.[g]) {
          lemma = g;
          entry = lex.entries[g];
          break;
        }
      }
    }
  }

  const artVocab = article?.vocab_items?.find(
    (v) =>
      v.lemma.toLowerCase() === lemma ||
      v.surface_forms.some((sf) => sf.toLowerCase() === cleaned)
  );

  const found = Boolean(entry || artVocab);
  return {
    query: payload.text.trim(),
    lemma: artVocab?.lemma || lemma,
    found,
    provider: entry ? (lex?.source === 'original_sample' ? '原创样刊词义' : 'ecdict_embedded_slice') : artVocab ? 'article_vocab' : 'none',
    phonetic: entry?.ph || artVocab?.phonetic || '',
    pos: entry?.pos || artVocab?.pos || '',
    translation_zh: entry?.zh || artVocab?.dict_meaning || artVocab?.context_meaning || '',
    definition_en: entry?.en || '',
    is_kaoyan_syllabus: Boolean(entry?.ky),
    kaoyan_real_freq: entry?.rf ?? artVocab?.real_exam_freq ?? 0,
    corpus_freq_label: entry?.cf || artVocab?.corpus_freq_rank || '',
    exam_level: entry?.el || artVocab?.exam_level || '',
    collins: 0,
    oxford_3000: false,
    article_context_meaning: artVocab?.context_meaning || '',
    is_polysemy: Boolean(artVocab?.is_polysemy),
    context_note: artVocab?.context_note || '',
  };
}

export const api = {
  getRuntimeMode: () => detectRuntimeMode(),

  clearStaticCache: () => {
    staticEditionCache.clear();
  },

  /** Detect whether a newer frontend bundle has been deployed (crucial for iPadOS standalone PWA). */
  checkAppUpdate: async (): Promise<boolean> => {
    try {
      const currentScript = document.querySelector<HTMLScriptElement>(
        'script[type="module"][src*="/assets/index-"]'
      );
      if (!currentScript) return false;
      const currentMatch = currentScript.getAttribute('src')?.match(/index-[A-Za-z0-9_-]+\.js/);
      if (!currentMatch) return false;

      const res = await fetch(`/index.html?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) return false;
      const html = await res.text();
      const latestMatch = html.match(/index-[A-Za-z0-9_-]+\.js/);
      return Boolean(latestMatch && latestMatch[0] !== currentMatch[0]);
    } catch {
      return false;
    }
  },

  getStatus: async (): Promise<SystemStatus> => {
    if (sampleReader) return staticFallbackStatus();
    const mode = await detectRuntimeMode();
    if (mode === 'local_fastapi') {
      return request<SystemStatus>('/api/settings/status');
    }
    try {
      return await request<SystemStatus>('/api/settings/status');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('口令') || msg.includes('401')) {
        throw err;
      }
      return staticFallbackStatus();
    }
  },

  listEditions: async (bustCache = false): Promise<EditionSummary[]> => {
    const mode = await detectRuntimeMode();
    if (mode === 'local_fastapi') {
      return request<EditionSummary[]>('/api/editions');
    }
    return fetchStaticIndex(bustCache);
  },

  getLatestEdition: async (examType: ExamType, bustCache = false): Promise<EditionDetail | null> => {
    const mode = await detectRuntimeMode();
    if (mode === 'local_fastapi') {
      return request<EditionDetail | null>(`/api/editions/latest?exam_type=${examType}`);
    }
    const list = await fetchStaticIndex(bustCache);
    if (list.length === 0) return null;
    const raw = await fetchStaticEditionRaw(list[0].edition_date, bustCache);
    return formatStaticEditionDetail(raw, examType);
  },

  getEditionByDate: async (
    date: string,
    examType: ExamType,
    bustCache = false
  ): Promise<EditionDetail> => {
    const mode = await detectRuntimeMode();
    if (mode === 'local_fastapi') {
      return request<EditionDetail>(
        `/api/editions/${encodeURIComponent(date)}?exam_type=${examType}`
      );
    }
    const raw = await fetchStaticEditionRaw(date, bustCache);
    return formatStaticEditionDetail(raw, examType);
  },

  triggerGenerate: async (
    date?: string
  ): Promise<{ accepted: boolean; edition_date?: string; detail?: string }> => {
    const mode = await detectRuntimeMode();
    if (mode === 'local_fastapi') {
      return request<{ accepted: boolean; edition_date?: string; detail?: string }>(
        `/api/editions/generate${date ? `?edition_date=${encodeURIComponent(date)}` : ''}`,
        { method: 'POST' }
      );
    }
    return {
      accepted: false,
      detail:
        '静态刊物由维护者审核后发布。',
    };
  },

  getJobStatus: async (): Promise<JobStatus> => {
    const mode = await detectRuntimeMode();
    if (mode === 'local_fastapi') {
      return request<JobStatus>('/api/editions/job/status');
    }
    return {
      running: false,
      edition_date: null,
      message: '云端静态模式（维护者手动发布）',
      last_result: null,
      error: null,
      updated_at: null,
    };
  },

  getArticle: async (id: number): Promise<ArticleDetail> => {
    const mode = await detectRuntimeMode();
    if (mode === 'local_fastapi') {
      return request<ArticleDetail>(`/api/articles/${id}`);
    }
    const slot = staticArticleIndex.get(id);
    if (!slot) {
      throw new Error('文章未加载，请刷新页面');
    }
    const a = slot.article;
    const readUrls = loadReadUrlSet();
    return {
      ...a,
      is_read: readUrls.has(a.source_url),
      vocab_count: a.vocab_items?.length ?? 0,
      expression_count: a.expressions?.length ?? 0,
    };
  },

  setArticleRead: async (id: number, isRead: boolean): Promise<{ id: number; is_read: boolean }> => {
    const mode = await detectRuntimeMode();
    if (mode === 'local_fastapi') {
      return request<{ id: number; is_read: boolean }>(`/api/articles/${id}/read`, {
        method: 'PATCH',
        body: JSON.stringify({ is_read: isRead }),
      });
    }
    const slot = staticArticleIndex.get(id);
    if (slot) {
      const set = loadReadUrlSet();
      if (isRead) set.add(slot.article.source_url);
      else set.delete(slot.article.source_url);
      saveReadUrlSet(set);
    }
    return { id, is_read: isRead };
  },

  lookupLocal: async (payload: {
    text: string;
    article_id?: number;
    paragraph_seq?: number;
  }): Promise<LocalLookupResult> => {
    const mode = await detectRuntimeMode();
    if (mode === 'local_fastapi') {
      return request<LocalLookupResult>('/api/lookup/local', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    }
    return lookupStaticLocal(payload);
  },

  lookupAI: async (payload: {
    text: string;
    context_sentence?: string;
    paragraph_text?: string;
    article_id?: number;
    paragraph_seq?: number;
    exam_type: ExamType;
  }): Promise<AILookupResult> => {
    const mode = await detectRuntimeMode();
    if (mode === 'local_fastapi') {
      return request<AILookupResult>('/api/lookup/ai', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    }

    // Cloud mode: attach paragraph fallback translation & check browser cache first
    let paraZh = '';
    if (payload.article_id !== undefined && payload.paragraph_seq !== undefined) {
      const slot = staticArticleIndex.get(payload.article_id);
      const para = slot?.article.paragraphs.find((p) => p.seq_no === payload.paragraph_seq);
      paraZh = para?.zh_text || '';
    }

    const cacheKey = `${payload.article_id || 0}|${payload.paragraph_seq ?? -1}|${payload.exam_type}|${payload.text.trim().toLowerCase()}`;
    const cache = loadAICache();
    if (cache[cacheKey]) {
      return { ...cache[cacheKey], mode: 'cached' };
    }

    try {
      const res = await request<AILookupResult>('/api/lookup/ai', {
        method: 'POST',
        body: JSON.stringify({ ...payload, paragraph_zh_fallback: paraZh }),
      });
      if (res.mode === 'ai_live') {
        saveAICacheEntry(cacheKey, res);
      }
      return res;
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('口令') || msg.includes('401')) {
        throw err;
      }
      // Graceful fallback when previewing static bundle without Cloudflare Functions
      const examName = payload.exam_type === 2 ? '考研英语（二）' : '考研英语（一）';
      return {
        query: payload.text.trim(),
        lookup_type: payload.text.trim().includes(' ') ? 'phrase' : 'word',
        mode: 'antigravity_assist',
        provider: 'cloud_static',
        meaning_zh: '',
        literal_zh: '',
        is_polysemy: false,
        polysemy_note: '',
        grammar_note: '',
        exam_tip: '部署至 Cloudflare Pages 并配置免费 GEMINI_API_KEY 后即可开启实时 AI 精解。',
        paragraph_zh_fallback: paraZh,
        antigravity_prompt: `请以${examName}教研老师视角精解：${payload.text.trim()}\n所在语境：${payload.paragraph_text || ''}`,
      };
    }
  },

  evaluateSummary: async (payload: {
    article_id?: number;
    article_title: string;
    article_text: string;
    structure_summary: string;
    article_vocab: string[];
    article_expressions: string[];
    user_summary: string;
    summary_lang: 'auto' | 'zh' | 'en';
    exam_type: ExamType;
  }): Promise<SummaryEvaluateResult> => {
    return request<SummaryEvaluateResult>('/api/articles/evaluate-summary', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
};
