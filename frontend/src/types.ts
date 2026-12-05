export type ExamType = 1 | 2;
export type ThemeMode = 'paper' | 'sepia' | 'dark';
export type TranslationMode = 'english_only' | 'paragraph' | 'full_text';

export interface EditionSummary {
  id: number;
  edition_date: string;
  status: string;
  provider_used: string;
  article_count: number;
  source_fetched_count: number;
  published_at: string | null;
}

export interface ArticleSummary {
  id: number;
  display_order: number;
  title: string;
  title_zh: string;
  source_name: string;
  source_url: string;
  published_source_at: string | null;
  category: string;
  tier: 'intensive' | 'extensive' | string;
  word_count: number;
  read_minutes: number;
  fit_exam1: number;
  fit_exam2: number;
  difficulty: number;
  editorial_note: string;
  is_read: boolean;
  vocab_count: number;
  expression_count: number;
}

export interface EditionDetail extends EditionSummary {
  articles: ArticleSummary[];
}

export interface ParagraphItem {
  seq_no: number;
  en_text: string;
  zh_text: string;
}

export interface VocabItem {
  lemma: string;
  surface_forms: string[];
  article_count: number;
  paragraph_seqs: number[];
  exam_level: string;
  real_exam_freq: number;
  corpus_freq_rank: string;
  phonetic: string;
  pos: string;
  dict_meaning: string;
  context_meaning: string;
  is_polysemy: boolean;
  context_note: string;
}

export interface ExpressionItem {
  expression: string;
  meaning_zh: string;
  usage_type: 'reading_collocation' | 'writing_upgrade';
  writing_tip: string;
  paragraph_seq: number;
  example_sentence: string;
}

export interface ArticleDetail extends ArticleSummary {
  full_translation: string;
  structure_summary: string;
  paragraphs: ParagraphItem[];
  vocab_items: VocabItem[];
  expressions: ExpressionItem[];
}

export interface LocalLookupResult {
  query: string;
  lemma: string;
  found: boolean;
  provider: string;
  phonetic: string;
  pos: string;
  translation_zh: string;
  definition_en: string;
  is_kaoyan_syllabus: boolean;
  kaoyan_real_freq: number;
  corpus_freq_label: string;
  exam_level: string;
  collins: number;
  oxford_3000: boolean;
  article_context_meaning: string;
  is_polysemy: boolean;
  context_note: string;
}

export interface AILookupResult {
  query: string;
  lookup_type: 'word' | 'phrase' | 'sentence' | string;
  mode: 'ai_live' | 'cached' | 'antigravity_assist' | string;
  provider: string;
  meaning_zh: string;
  literal_zh: string;
  is_polysemy: boolean;
  polysemy_note: string;
  grammar_note: string;
  exam_tip: string;
  paragraph_zh_fallback: string;
  antigravity_prompt: string;
}

export interface SystemStatus {
  llm_provider: 'antigravity' | 'gemini' | 'deepseek' | string;
  live_api_ready: boolean;
  active_model: string;
  default_exam_type: number;
  passcode_enabled: boolean;
  schedule: {
    enabled: boolean;
    prepare_time: string;
    publish_time: string;
  };
  dictionary: {
    sqlite_ecdict: {
      available: boolean;
      entries: number;
      forms: number;
      kaoyan_entries: number;
    };
    mdx_extension: {
      available: boolean;
      detected_files: string[];
      directory: string;
    };
  };
  sources_count: number;
  sources: { name: string; category: string; url: string }[];
}

export interface JobStatus {
  running: boolean;
  edition_date: string | null;
  message: string;
  last_result: Record<string, unknown> | null;
  error: string | null;
  updated_at: string | null;
}

export interface SummaryDimensionScore {
  name: string;
  score: number;
  max_score: number;
  comment: string;
}

export interface GrammarIssueItem {
  original: string;
  corrected: string;
  issue_type: string;
  explanation: string;
}

export interface VocabUpgradeItem {
  used: string;
  suggested: string;
  from_article: boolean;
  reason: string;
}

export interface SummaryEvaluateResult {
  mode: 'ai_live' | 'antigravity_assist' | string;
  provider: string;
  language_detected: 'zh' | 'en';
  overall_score: number;
  kaoyan_band: string;
  overall_comment: string;
  dimension_scores: SummaryDimensionScore[];
  strengths: string[];
  missing_points: string[];
  misunderstandings: string[];
  grammar_issues: GrammarIssueItem[];
  vocab_upgrades: VocabUpgradeItem[];
  polished_version: string;
  model_answer: string;
  antigravity_prompt: string;
}

export interface SummaryAttemptRecord {
  id: string;
  createdAt: string;
  examType: ExamType;
  userSummary: string;
  result: SummaryEvaluateResult;
}
