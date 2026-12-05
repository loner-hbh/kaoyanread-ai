from datetime import datetime
from typing import Literal, Optional
from pydantic import BaseModel, Field


class ParagraphPayload(BaseModel):
    seq_no: int
    en_text: str
    zh_text: str = ""


class VocabPayload(BaseModel):
    lemma: str
    surface_forms: list[str] = Field(default_factory=list)
    article_count: int = 1
    paragraph_seqs: list[int] = Field(default_factory=list)
    exam_level: str = "考研大纲"
    real_exam_freq: int = 0
    corpus_freq_rank: str = ""
    phonetic: str = ""
    pos: str = ""
    dict_meaning: str = ""
    context_meaning: str = ""
    is_polysemy: bool = False
    context_note: str = ""


class ExpressionPayload(BaseModel):
    expression: str
    meaning_zh: str
    usage_type: Literal["reading_collocation", "writing_upgrade"] = "reading_collocation"
    writing_tip: str = ""
    paragraph_seq: int = 0
    example_sentence: str = ""


class ArticleImportPayload(BaseModel):
    title: str
    title_zh: str = ""
    source_name: str
    source_url: str
    published_source_at: Optional[str] = None
    category: str = "社会文化"
    tier: Literal["intensive", "extensive"] = "extensive"
    fit_exam1: int = Field(default=3, ge=1, le=5)
    fit_exam2: int = Field(default=3, ge=1, le=5)
    difficulty: int = Field(default=3, ge=1, le=5)
    editorial_note: str = ""
    full_translation: str = ""
    structure_summary: str = ""
    paragraphs: list[ParagraphPayload] = Field(default_factory=list)
    vocab_items: list[VocabPayload] = Field(default_factory=list)
    expressions: list[ExpressionPayload] = Field(default_factory=list)


class EditionImportPayload(BaseModel):
    edition_date: str  # YYYY-MM-DD
    provider_used: str = "antigravity"
    source_fetched_count: int = 0
    articles: list[ArticleImportPayload] = Field(default_factory=list)


# API Response Schemas
class EditionSummaryOut(BaseModel):
    id: int
    edition_date: str
    status: str
    provider_used: str
    article_count: int
    source_fetched_count: int
    published_at: Optional[datetime] = None


class ArticleSummaryOut(BaseModel):
    id: int
    display_order: int
    title: str
    title_zh: str
    source_name: str
    source_url: str
    published_source_at: Optional[str] = None
    category: str
    tier: str
    word_count: int
    read_minutes: int
    fit_exam1: int
    fit_exam2: int
    difficulty: int
    editorial_note: str
    is_read: bool
    vocab_count: int = 0
    expression_count: int = 0


class ArticleDetailOut(ArticleSummaryOut):
    full_translation: str
    structure_summary: str
    paragraphs: list[ParagraphPayload]
    vocab_items: list[VocabPayload]
    expressions: list[ExpressionPayload]


class EditionDetailOut(EditionSummaryOut):
    articles: list[ArticleSummaryOut]


class LocalLookupRequest(BaseModel):
    text: str
    article_id: Optional[int] = None
    paragraph_seq: Optional[int] = None


class LocalLookupResponse(BaseModel):
    query: str
    lemma: str
    found: bool
    provider: str = "ecdict_sqlite"
    phonetic: str = ""
    pos: str = ""
    translation_zh: str = ""
    definition_en: str = ""
    is_kaoyan_syllabus: bool = False
    kaoyan_real_freq: int = 0
    corpus_freq_label: str = ""
    exam_level: str = ""
    collins: int = 0
    oxford_3000: bool = False
    # Context enrichment if word appears in article's pre-analyzed vocab
    article_context_meaning: str = ""
    is_polysemy: bool = False
    context_note: str = ""


class AILookupRequest(BaseModel):
    text: str
    context_sentence: str = ""
    paragraph_text: str = ""
    article_id: Optional[int] = None
    paragraph_seq: Optional[int] = None
    exam_type: int = 1


class AILookupResponse(BaseModel):
    query: str
    lookup_type: str  # word | phrase | sentence
    mode: str  # ai_live | cached | antigravity_assist
    provider: str
    meaning_zh: str = ""
    literal_zh: str = ""
    is_polysemy: bool = False
    polysemy_note: str = ""
    grammar_note: str = ""
    exam_tip: str = ""
    paragraph_zh_fallback: str = ""
    antigravity_prompt: str = ""


class SummaryDimensionScore(BaseModel):
    name: str
    score: int
    max_score: int
    comment: str = ""


class GrammarIssueItem(BaseModel):
    original: str
    corrected: str
    issue_type: str = "语法错误"
    explanation: str = ""


class VocabUpgradeItem(BaseModel):
    used: str
    suggested: str
    from_article: bool = False
    reason: str = ""


class SummaryEvaluateRequest(BaseModel):
    article_id: Optional[int] = None
    article_title: str = ""
    article_text: str = ""
    structure_summary: str = ""
    article_vocab: list[str] = Field(default_factory=list)
    article_expressions: list[str] = Field(default_factory=list)
    user_summary: str
    summary_lang: Literal["auto", "zh", "en"] = "auto"
    exam_type: int = 1


class SummaryEvaluateResponse(BaseModel):
    mode: str  # ai_live | antigravity_assist
    provider: str
    language_detected: Literal["zh", "en"]
    overall_score: int = 0
    kaoyan_band: str = ""
    overall_comment: str = ""
    dimension_scores: list[SummaryDimensionScore] = Field(default_factory=list)
    strengths: list[str] = Field(default_factory=list)
    missing_points: list[str] = Field(default_factory=list)
    misunderstandings: list[str] = Field(default_factory=list)
    grammar_issues: list[GrammarIssueItem] = Field(default_factory=list)
    vocab_upgrades: list[VocabUpgradeItem] = Field(default_factory=list)
    polished_version: str = ""
    model_answer: str = ""
    antigravity_prompt: str = ""
