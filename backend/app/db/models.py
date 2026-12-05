from datetime import datetime, timezone
from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import relationship
from app.db.database import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class DailyEdition(Base):
    __tablename__ = "daily_editions"

    id = Column(Integer, primary_key=True, index=True)
    edition_date = Column(String(10), unique=True, nullable=False, index=True)  # YYYY-MM-DD
    status = Column(String(20), nullable=False, default="pending")  # pending/running/published/failed
    provider_used = Column(String(32), nullable=False, default="antigravity")
    article_count = Column(Integer, nullable=False, default=0)
    source_fetched_count = Column(Integer, nullable=False, default=0)
    error_message = Column(Text, nullable=True)
    published_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=_utcnow, nullable=False)

    articles = relationship(
        "Article",
        back_populates="edition",
        cascade="all, delete-orphan",
        order_by="Article.display_order",
    )


class Article(Base):
    __tablename__ = "articles"

    id = Column(Integer, primary_key=True, index=True)
    edition_id = Column(Integer, ForeignKey("daily_editions.id", ondelete="CASCADE"), nullable=False, index=True)
    display_order = Column(Integer, nullable=False, default=0)

    title = Column(String(500), nullable=False)
    title_zh = Column(String(500), nullable=False, default="")
    source_name = Column(String(120), nullable=False)
    source_url = Column(String(1000), unique=True, nullable=False)
    published_source_at = Column(String(64), nullable=True)

    category = Column(String(64), nullable=False, default="社会文化")  # 科技/经济/社会文化/教育医疗
    tier = Column(String(20), nullable=False, default="extensive")  # intensive | extensive
    word_count = Column(Integer, nullable=False, default=0)
    read_minutes = Column(Integer, nullable=False, default=5)

    fit_exam1 = Column(Integer, nullable=False, default=3)  # 1-5
    fit_exam2 = Column(Integer, nullable=False, default=3)  # 1-5
    difficulty = Column(Integer, nullable=False, default=3)  # 1-5

    editorial_note = Column(Text, nullable=False, default="")  # 语言学者选篇理由
    full_translation = Column(Text, nullable=False, default="")  # 篇章级润色全文翻译
    structure_summary = Column(Text, nullable=False, default="")  # 行文逻辑脉络

    is_read = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime, default=_utcnow, nullable=False)

    edition = relationship("DailyEdition", back_populates="articles")
    paragraphs = relationship(
        "ArticleParagraph",
        back_populates="article",
        cascade="all, delete-orphan",
        order_by="ArticleParagraph.seq_no",
    )
    vocab_items = relationship(
        "ArticleVocab",
        back_populates="article",
        cascade="all, delete-orphan",
        order_by="ArticleVocab.id",
    )
    expressions = relationship(
        "ArticleExpression",
        back_populates="article",
        cascade="all, delete-orphan",
        order_by="ArticleExpression.id",
    )


class ArticleParagraph(Base):
    __tablename__ = "article_paragraphs"
    __table_args__ = (UniqueConstraint("article_id", "seq_no", name="uq_article_para_seq"),)

    id = Column(Integer, primary_key=True, index=True)
    article_id = Column(Integer, ForeignKey("articles.id", ondelete="CASCADE"), nullable=False, index=True)
    seq_no = Column(Integer, nullable=False)  # 0-based paragraph index
    en_text = Column(Text, nullable=False)
    zh_text = Column(Text, nullable=False, default="")

    article = relationship("Article", back_populates="paragraphs")


class ArticleVocab(Base):
    __tablename__ = "article_vocab"

    id = Column(Integer, primary_key=True, index=True)
    article_id = Column(Integer, ForeignKey("articles.id", ondelete="CASCADE"), nullable=False, index=True)

    lemma = Column(String(120), nullable=False, index=True)
    surface_forms_json = Column(Text, nullable=False, default="[]")  # JSON list of exact forms in text
    article_count = Column(Integer, nullable=False, default=1)
    paragraph_seqs_json = Column(Text, nullable=False, default="[]")  # JSON list of paragraph seq_no

    exam_level = Column(String(40), nullable=False, default="考研大纲")  # 考研核心/考研大纲/高频进阶/超纲词
    real_exam_freq = Column(Integer, nullable=False, default=0)  # 历年真题考频
    corpus_freq_rank = Column(String(40), nullable=False, default="")  # 通用语料库频次标签
    phonetic = Column(String(120), nullable=False, default="")
    pos = Column(String(40), nullable=False, default="")
    dict_meaning = Column(Text, nullable=False, default="")  # 词典基础释义
    context_meaning = Column(Text, nullable=False, default="")  # 本文语境释义
    is_polysemy = Column(Boolean, nullable=False, default=False)  # 熟词僻义高亮标识
    context_note = Column(Text, nullable=False, default="")  # 考点/熟词僻义解析

    article = relationship("Article", back_populates="vocab_items")


class ArticleExpression(Base):
    __tablename__ = "article_expressions"

    id = Column(Integer, primary_key=True, index=True)
    article_id = Column(Integer, ForeignKey("articles.id", ondelete="CASCADE"), nullable=False, index=True)

    expression = Column(String(300), nullable=False)
    meaning_zh = Column(String(500), nullable=False)
    usage_type = Column(String(40), nullable=False, default="reading_collocation")  # reading_collocation | writing_upgrade
    writing_tip = Column(Text, nullable=False, default="")
    paragraph_seq = Column(Integer, nullable=False, default=0)
    example_sentence = Column(Text, nullable=False, default="")

    article = relationship("Article", back_populates="expressions")


class SelectionCache(Base):
    __tablename__ = "selection_cache"

    id = Column(Integer, primary_key=True, index=True)
    cache_key = Column(String(64), unique=True, nullable=False, index=True)
    selected_text = Column(Text, nullable=False)
    lookup_type = Column(String(20), nullable=False, default="word")  # word | phrase | sentence
    provider = Column(String(32), nullable=False, default="gemini")
    ai_result_json = Column(Text, nullable=False)
    created_at = Column(DateTime, default=_utcnow, nullable=False)
