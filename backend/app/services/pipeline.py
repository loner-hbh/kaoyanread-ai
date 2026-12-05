"""
Daily edition curation, anti-hallucination verification, dictionary enrichment,
SQLite persistence, and static JSON export pipeline.

Supports 3 LLM modes seamlessly:
  - antigravity: Fetch candidates -> Antigravity curates JSON -> import_edition_payload()
  - gemini:      Fully automated two-stage curation via Google AI Studio Free Tier
  - deepseek:    Fully automated two-stage curation via DeepSeek API
"""
from __future__ import annotations

import json
import math
import re
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable, Optional
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db.models import (
    Article,
    ArticleExpression,
    ArticleParagraph,
    ArticleVocab,
    DailyEdition,
)
from app.schemas.edition import (
    ArticleImportPayload,
    EditionImportPayload,
    ExpressionPayload,
    ParagraphPayload,
    VocabPayload,
)
from app.services.dictionary import get_dictionary_service
from app.services.fetcher import CandidateArticle, fetch_daily_candidates
from app.services.llm_client import BaseLLMProvider, get_llm_provider


_TOKEN_RE = re.compile(r"\b[A-Za-z][A-Za-z'-]{1,}\b")

# Common function words excluded when auto-supplementing Kaoyan vocabulary
_STOPWORDS = {
    "the", "be", "to", "of", "and", "a", "in", "that", "have", "i", "it", "for", "not",
    "on", "with", "he", "as", "you", "do", "at", "this", "but", "his", "by", "from",
    "they", "we", "say", "her", "she", "or", "an", "will", "my", "one", "all", "would",
    "there", "their", "what", "so", "up", "out", "if", "about", "who", "get", "which",
    "go", "me", "when", "make", "can", "like", "time", "no", "just", "him", "know",
    "take", "people", "into", "year", "your", "good", "some", "could", "them", "see",
    "other", "than", "then", "now", "look", "only", "come", "its", "over", "think",
    "also", "back", "after", "use", "two", "how", "our", "work", "first", "well",
    "way", "even", "new", "want", "because", "any", "these", "give", "day", "most",
    "us", "are", "was", "were", "been", "being", "has", "had", "does", "did", "more",
    "much", "very", "such", "many", "may", "might", "must", "should", "still", "where",
    "while", "before", "between", "through", "during", "without", "under", "again",
}


CURATOR_SYSTEM_PROMPT = """你是一位资深的英美语言学者兼中国考研英语（英语一、英语二）命题研究专家。
你的任务是从候选外刊中挑选最具考研阅读与写作积累价值的高品质英文文章，并进行专业级精读加工。
严禁编造原文中不存在的词汇或句子，所有输出必须严格符合要求的 JSON 格式。"""


def _index_article_tokens(paragraphs: list[ParagraphPayload]) -> dict[str, dict]:
    """Scan paragraphs and map canonical lemma -> exact surface forms, count, paragraph seqs."""
    dict_svc = get_dictionary_service()
    index: dict[str, dict] = {}
    for para in paragraphs:
        for match in _TOKEN_RE.finditer(para.en_text):
            raw = match.group(0).strip("-'")
            if len(raw) < 3:
                continue
            lemma = dict_svc.lemmatize(raw)
            if not lemma or len(lemma) < 3:
                continue
            slot = index.setdefault(
                lemma, {"forms": set(), "count": 0, "paragraph_seqs": set()}
            )
            slot["forms"].add(raw)
            slot["count"] += 1
            slot["paragraph_seqs"].add(para.seq_no)
    return index


def _verify_and_enrich_vocab(
    paragraphs: list[ParagraphPayload], raw_vocab: list[VocabPayload]
) -> list[VocabPayload]:
    """Anti-hallucination back-verification + ECDICT / Kaoyan real-exam frequency enrichment."""
    dict_svc = get_dictionary_service()
    token_index = _index_article_tokens(paragraphs)

    verified: list[VocabPayload] = []
    seen_lemmas: set[str] = set()

    for item in raw_vocab:
        cand_lemma = dict_svc.lemmatize(item.lemma)
        hit = token_index.get(cand_lemma)
        if hit is None:
            # Try surface forms if lemma slightly differed
            for sf in item.surface_forms:
                alt = dict_svc.lemmatize(sf)
                if alt in token_index:
                    cand_lemma = alt
                    hit = token_index[alt]
                    break
        if hit is None or cand_lemma in seen_lemmas:
            continue

        seen_lemmas.add(cand_lemma)
        dres = dict_svc.lookup(cand_lemma)
        verified.append(
            VocabPayload(
                lemma=cand_lemma,
                surface_forms=sorted(hit["forms"]),
                article_count=hit["count"],
                paragraph_seqs=sorted(hit["paragraph_seqs"]),
                exam_level=dres.exam_level if dres.found else (item.exam_level or "外刊进阶"),
                real_exam_freq=dres.kaoyan_real_freq if dres.found else item.real_exam_freq,
                corpus_freq_rank=dres.corpus_freq_label if dres.found else item.corpus_freq_rank,
                phonetic=dres.phonetic if (dres.found and dres.phonetic) else item.phonetic,
                pos=dres.pos if (dres.found and dres.pos) else item.pos,
                dict_meaning=dres.translation_zh if dres.found else item.dict_meaning,
                context_meaning=item.context_meaning or (dres.translation_zh.splitlines()[0] if dres.found and dres.translation_zh else ""),
                is_polysemy=item.is_polysemy,
                context_note=item.context_note,
            )
        )

    # Auto-supplement high-value Kaoyan words from the article if fewer than 10 curated items
    if len(verified) < 12:
        auto_candidates: list[tuple[int, int, str, dict, object]] = []
        for lemma, hit in token_index.items():
            if lemma in seen_lemmas or lemma in _STOPWORDS:
                continue
            dres = dict_svc.lookup(lemma)
            if not dres.found:
                continue
            if dres.kaoyan_real_freq > 0 or dres.is_kaoyan_syllabus:
                priority = dres.kaoyan_real_freq * 10 + (20 if dres.is_kaoyan_syllabus else 0)
                auto_candidates.append((priority, hit["count"], lemma, hit, dres))

        auto_candidates.sort(key=lambda x: (-x[0], -x[1], x[2]))
        for _, _, lemma, hit, dres in auto_candidates[: max(0, 14 - len(verified))]:
            seen_lemmas.add(lemma)
            first_line = dres.translation_zh.splitlines()[0] if dres.translation_zh else ""
            verified.append(
                VocabPayload(
                    lemma=lemma,
                    surface_forms=sorted(hit["forms"]),
                    article_count=hit["count"],
                    paragraph_seqs=sorted(hit["paragraph_seqs"]),
                    exam_level=dres.exam_level,
                    real_exam_freq=dres.kaoyan_real_freq,
                    corpus_freq_rank=dres.corpus_freq_label,
                    phonetic=dres.phonetic,
                    pos=dres.pos,
                    dict_meaning=dres.translation_zh,
                    context_meaning=first_line,
                    is_polysemy=False,
                    context_note="",
                )
            )

    # Sort: polysemy highlights first, then highest Kaoyan real-exam frequency, then article count
    verified.sort(key=lambda v: (not v.is_polysemy, -v.real_exam_freq, -v.article_count, v.lemma))
    return verified


def _verify_expressions(
    paragraphs: list[ParagraphPayload], raw_exprs: list[ExpressionPayload]
) -> list[ExpressionPayload]:
    valid: list[ExpressionPayload] = []
    max_seq = max(0, len(paragraphs) - 1)
    for ex in raw_exprs:
        expr_text = ex.expression.strip()
        if not expr_text or not ex.meaning_zh.strip():
            continue
        # Auto-locate paragraph if exact phrase appears in a paragraph
        found_seq = min(max(0, ex.paragraph_seq), max_seq)
        low_expr = expr_text.lower()
        for p in paragraphs:
            if low_expr in p.en_text.lower():
                found_seq = p.seq_no
                break
        example = ex.example_sentence.strip()
        if not example and paragraphs:
            example = paragraphs[found_seq].en_text[:260]
        valid.append(
            ExpressionPayload(
                expression=expr_text,
                meaning_zh=ex.meaning_zh.strip(),
                usage_type=ex.usage_type,
                writing_tip=ex.writing_tip.strip(),
                paragraph_seq=found_seq,
                example_sentence=example,
            )
        )
    return valid


def _build_edition_word_lexicon(edition: DailyEdition) -> dict:
    """
    Build a compact offline dictionary slice covering every unique English word
    across all articles in this edition so Cloudflare Pages / iPad PWA can do
    <1ms offline word lookup + lemmatization + Kaoyan frequency without a backend DB.
    """
    dict_svc = get_dictionary_service()
    lemmas_map: dict[str, str] = {}
    entries_map: dict[str, dict] = {}
    seen_tokens: set[str] = set()

    for art in edition.articles:
        texts = [art.title] + [p.en_text for p in art.paragraphs]
        for txt in texts:
            for m in _TOKEN_RE.finditer(txt):
                tok = m.group(0).strip("-'").lower()
                if len(tok) < 2 or tok in seen_tokens:
                    continue
                seen_tokens.add(tok)
                res = dict_svc.lookup(tok)
                if not res.found:
                    continue
                lemma = res.lemma.lower()
                if tok != lemma:
                    lemmas_map[tok] = lemma
                if lemma not in entries_map:
                    # Keep compact English gloss (first 2 lines) to stay lightweight for mobile
                    en_short = "\n".join((res.definition_en or "").splitlines()[:2])
                    entries_map[lemma] = {
                        "ph": res.phonetic,
                        "pos": res.pos,
                        "zh": res.translation_zh,
                        "en": en_short,
                        "ky": res.is_kaoyan_syllabus,
                        "rf": res.kaoyan_real_freq,
                        "cf": res.corpus_freq_label,
                        "el": res.exam_level,
                    }

    return {"lemmas": lemmas_map, "entries": entries_map}


def export_edition_static_json(db: Session, edition: DailyEdition) -> Path:
    """Export published edition (+ compact word lexicon) to data/editions/ and frontend/public/static-editions/."""
    settings = get_settings()
    out_file = settings.editions_dir / f"{edition.edition_date}.json"

    articles_data = []
    for art in edition.articles:
        articles_data.append(
            {
                "id": art.id,
                "display_order": art.display_order,
                "title": art.title,
                "title_zh": art.title_zh,
                "source_name": art.source_name,
                "source_url": art.source_url,
                "published_source_at": art.published_source_at,
                "category": art.category,
                "tier": art.tier,
                "word_count": art.word_count,
                "read_minutes": art.read_minutes,
                "fit_exam1": art.fit_exam1,
                "fit_exam2": art.fit_exam2,
                "difficulty": art.difficulty,
                "editorial_note": art.editorial_note,
                "full_translation": art.full_translation,
                "structure_summary": art.structure_summary,
                "paragraphs": [
                    {"seq_no": p.seq_no, "en_text": p.en_text, "zh_text": p.zh_text}
                    for p in art.paragraphs
                ],
                "vocab_items": [
                    {
                        "lemma": v.lemma,
                        "surface_forms": json.loads(v.surface_forms_json or "[]"),
                        "article_count": v.article_count,
                        "paragraph_seqs": json.loads(v.paragraph_seqs_json or "[]"),
                        "exam_level": v.exam_level,
                        "real_exam_freq": v.real_exam_freq,
                        "corpus_freq_rank": v.corpus_freq_rank,
                        "phonetic": v.phonetic,
                        "pos": v.pos,
                        "dict_meaning": v.dict_meaning,
                        "context_meaning": v.context_meaning,
                        "is_polysemy": v.is_polysemy,
                        "context_note": v.context_note,
                    }
                    for v in art.vocab_items
                ],
                "expressions": [
                    {
                        "expression": e.expression,
                        "meaning_zh": e.meaning_zh,
                        "usage_type": e.usage_type,
                        "writing_tip": e.writing_tip,
                        "paragraph_seq": e.paragraph_seq,
                        "example_sentence": e.example_sentence,
                    }
                    for e in art.expressions
                ],
            }
        )

    word_lexicon = _build_edition_word_lexicon(edition)

    snapshot = {
        "edition_date": edition.edition_date,
        "status": edition.status,
        "provider_used": edition.provider_used,
        "article_count": edition.article_count,
        "source_fetched_count": edition.source_fetched_count,
        "published_at": edition.published_at.isoformat() if edition.published_at else None,
        "articles": articles_data,
        "word_lexicon": word_lexicon,
    }
    snapshot_text = json.dumps(snapshot, ensure_ascii=False, indent=2)
    out_file.write_text(snapshot_text, encoding="utf-8")

    # Refresh index.json by merging DB rows AND existing on-disk edition JSON snapshots
    # (critical for stateless CI runners like GitHub Actions so past editions remain listed)
    merged_index: dict[str, dict] = {}
    for existing_file in sorted(settings.editions_dir.glob("????-??-??.json")):
        try:
            d = json.loads(existing_file.read_text(encoding="utf-8"))
            ed_date = str(d.get("edition_date") or existing_file.stem)
            merged_index[ed_date] = {
                "id": int(ed_date.replace("-", "")) if ed_date.replace("-", "").isdigit() else 1,
                "edition_date": ed_date,
                "status": d.get("status", "published"),
                "article_count": int(d.get("article_count") or len(d.get("articles", []))),
                "source_fetched_count": int(d.get("source_fetched_count") or 0),
                "provider_used": d.get("provider_used", "antigravity"),
                "published_at": d.get("published_at"),
            }
        except Exception:
            continue

    editions = (
        db.query(DailyEdition)
        .filter(DailyEdition.status == "published")
        .order_by(DailyEdition.edition_date.desc())
        .all()
    )
    for ed in editions:
        merged_index[ed.edition_date] = {
            "id": ed.id,
            "edition_date": ed.edition_date,
            "status": ed.status,
            "article_count": ed.article_count,
            "source_fetched_count": ed.source_fetched_count,
            "provider_used": ed.provider_used,
            "published_at": ed.published_at.isoformat() if ed.published_at else None,
        }

    ordered_index = [merged_index[k] for k in sorted(merged_index.keys(), reverse=True)]
    index_payload = {
        "updated_at": datetime.now(timezone.utc).isoformat(),
        "editions": ordered_index,
    }
    index_text = json.dumps(index_payload, ensure_ascii=False, indent=2)
    (settings.editions_dir / "index.json").write_text(index_text, encoding="utf-8")

    # Mirror directly into frontend/public/static-editions/ for zero-step Cloudflare Pages deploy
    frontend_static_dir = settings.data_dir.parent / "frontend" / "public" / "static-editions"
    if (settings.data_dir.parent / "frontend").exists():
        frontend_static_dir.mkdir(parents=True, exist_ok=True)
        (frontend_static_dir / f"{edition.edition_date}.json").write_text(
            snapshot_text, encoding="utf-8"
        )
        (frontend_static_dir / "index.json").write_text(index_text, encoding="utf-8")

    return out_file


def import_edition_payload(db: Session, payload: EditionImportPayload, *, export_static: bool = True) -> DailyEdition:
    """
    Unified verified importer used by ALL 3 LLM modes (antigravity / gemini / deepseek).
    Replaces any existing draft/edition for the same edition_date cleanly.
    """
    existing = (
        db.query(DailyEdition)
        .filter(DailyEdition.edition_date == payload.edition_date)
        .first()
    )
    if existing is not None:
        db.delete(existing)
        db.flush()

    edition = DailyEdition(
        edition_date=payload.edition_date,
        status="published",
        provider_used=payload.provider_used,
        source_fetched_count=payload.source_fetched_count,
        article_count=0,
        published_at=datetime.now(timezone.utc),
    )
    db.add(edition)
    db.flush()

    # Keep intensive articles first
    sorted_articles = sorted(
        payload.articles,
        key=lambda a: (0 if a.tier == "intensive" else 1, -a.fit_exam1),
    )

    inserted = 0
    seen_urls: set[str] = set()
    for order_idx, art_in in enumerate(sorted_articles):
        if not art_in.paragraphs:
            continue
        url = art_in.source_url.strip()
        if url in seen_urls:
            continue
        # Ensure cross-edition uniqueness by removing stale duplicate URL only if needed
        dup_art = db.query(Article).filter(Article.source_url == url).first()
        if dup_art is not None:
            url = f"{url}#ed={payload.edition_date}"
        seen_urls.add(url)

        norm_paras = [
            ParagraphPayload(
                seq_no=i,
                en_text=p.en_text.strip(),
                zh_text=p.zh_text.strip(),
            )
            for i, p in enumerate(art_in.paragraphs)
            if p.en_text.strip()
        ]
        word_count = sum(len(p.en_text.split()) for p in norm_paras)
        read_minutes = max(2, math.ceil(word_count / 130))

        full_trans = art_in.full_translation.strip()
        if not full_trans:
            full_trans = "\n\n".join(p.zh_text for p in norm_paras if p.zh_text)

        verified_vocab = _verify_and_enrich_vocab(norm_paras, art_in.vocab_items)
        verified_exprs = _verify_expressions(norm_paras, art_in.expressions)

        art_row = Article(
            edition_id=edition.id,
            display_order=order_idx,
            title=art_in.title.strip(),
            title_zh=art_in.title_zh.strip() or art_in.title.strip(),
            source_name=art_in.source_name.strip(),
            source_url=url,
            published_source_at=art_in.published_source_at,
            category=art_in.category.strip() or "社会文化",
            tier=art_in.tier,
            word_count=word_count,
            read_minutes=read_minutes,
            fit_exam1=art_in.fit_exam1,
            fit_exam2=art_in.fit_exam2,
            difficulty=art_in.difficulty,
            editorial_note=art_in.editorial_note.strip(),
            full_translation=full_trans,
            structure_summary=art_in.structure_summary.strip(),
        )
        db.add(art_row)
        db.flush()

        for p in norm_paras:
            db.add(
                ArticleParagraph(
                    article_id=art_row.id,
                    seq_no=p.seq_no,
                    en_text=p.en_text,
                    zh_text=p.zh_text,
                )
            )
        for v in verified_vocab:
            db.add(
                ArticleVocab(
                    article_id=art_row.id,
                    lemma=v.lemma,
                    surface_forms_json=json.dumps(v.surface_forms, ensure_ascii=False),
                    article_count=v.article_count,
                    paragraph_seqs_json=json.dumps(v.paragraph_seqs),
                    exam_level=v.exam_level,
                    real_exam_freq=v.real_exam_freq,
                    corpus_freq_rank=v.corpus_freq_rank,
                    phonetic=v.phonetic,
                    pos=v.pos,
                    dict_meaning=v.dict_meaning,
                    context_meaning=v.context_meaning,
                    is_polysemy=v.is_polysemy,
                    context_note=v.context_note,
                )
            )
        for e in verified_exprs:
            db.add(
                ArticleExpression(
                    article_id=art_row.id,
                    expression=e.expression,
                    meaning_zh=e.meaning_zh,
                    usage_type=e.usage_type,
                    writing_tip=e.writing_tip,
                    paragraph_seq=e.paragraph_seq,
                    example_sentence=e.example_sentence,
                )
            )
        inserted += 1

    edition.article_count = inserted
    db.commit()
    db.refresh(edition)
    if export_static:
        export_edition_static_json(db, edition)
    return edition


def _llm_select_top10(
    provider: BaseLLMProvider, candidates: list[CandidateArticle], target_count: int = 10
) -> list[dict]:
    brief_list = [
        {
            "candidate_id": c.candidate_id,
            "title": c.title,
            "source_name": c.source_name,
            "default_category": c.default_category,
            "word_count": c.word_count,
            "summary": c.summary[:260],
        }
        for c in candidates
    ]
    user_prompt = f"""请从以下 {len(brief_list)} 篇外刊候选文章中，以语言学者和考研英语（一、二）教研专家的眼光精选 {min(target_count, len(brief_list))} 篇文章。
筛选要求：
1. 优先思辨评论、科技趋势、经济观察、社会文化、教育医疗议论文；排除纯快讯、娱乐八卦、体育战报。
2. 题材尽量均衡分布于四大类：科技、经济、社会文化、教育医疗。
3. 指定其中最适合考研深度精读的 2 篇为 "intensive"（核心精读），其余为 "extensive"（拓展阅读）。
4. 分别评估每篇对考研英语一（fit_exam1: 1-5）和英语二（fit_exam2: 1-5）的适配度与整体难度（difficulty: 1-5）。

候选列表：
{json.dumps(brief_list, ensure_ascii=False)}

请严格返回如下 JSON：
{{
  "selected": [
    {{
      "candidate_id": "C01",
      "tier": "intensive",
      "category": "科技",
      "fit_exam1": 5,
      "fit_exam2": 4,
      "difficulty": 4,
      "editorial_note": "一句话点出本文对考研阅读/写作的核心价值"
    }}
  ]
}}"""
    data = provider.complete_json(CURATOR_SYSTEM_PROMPT, user_prompt, temperature=0.2)
    return data.get("selected", [])


def _llm_process_single_article(
    provider: BaseLLMProvider, candidate: CandidateArticle, meta: dict
) -> ArticleImportPayload:
    para_objs = [{"seq_no": i, "en_text": p} for i, p in enumerate(candidate.paragraphs)]
    user_prompt = f"""请对以下外刊文章进行考研级精读加工：
标题：{candidate.title}
来源：{candidate.source_name}
分段原文：
{json.dumps(para_objs, ensure_ascii=False)}

要求：
1. title_zh：信达雅的中文标题。
2. paragraph_translations：长度必须与原文段落数（{len(para_objs)}段）完全一致，按 seq_no 对应提供偏直译、忠实于句法结构的逐段中文翻译。
3. full_translation：以整篇文章为上下文进行篇章级润色的流畅全文译文。**必须与原文段落数（{len(para_objs)}段）严格 1:1 一一对应并用双换行（\\n\\n）分隔**，严禁合并或拆分段落，严禁给原文没有编号的普通正文段落凭空添加 `1. / 2. / 3.` 序号；若原文小标题带有编号，须保留与原文一致的编号。
4. structure_summary：用 2-3 句话概括本文行文逻辑脉络（如：引出争议 → 数据论证 → 转折批判 → 展望）。
5. vocab_items：挑出 10-14 个最值得考研积累的词汇（**必须真实出现在原文中**），优先标注「熟词僻义」(is_polysemy=true)，给出原形 lemma、本文语境释义 context_meaning、考点/熟词僻义提示 context_note。
6. expressions：挑出 5-8 个优秀地道英文表达或高分句型（必须真实源自原文），区分 usage_type 为 "reading_collocation"（阅读高频搭配）或 "writing_upgrade"（大小作文高分迁移表达），附中文含义 meaning_zh、写作迁移建议 writing_tip 与所在段落 paragraph_seq。

请严格返回 JSON：
{{
  "title_zh": "...",
  "structure_summary": "...",
  "full_translation": "...",
  "paragraph_translations": [{{"seq_no": 0, "zh_text": "..."}}],
  "vocab_items": [
    {{
      "lemma": "address",
      "context_meaning": "处理，解决",
      "is_polysemy": true,
      "context_note": "熟词僻义：本文作动词‘处理/应对’，考研阅读高频考点"
    }}
  ],
  "expressions": [
    {{
      "expression": "...",
      "meaning_zh": "...",
      "usage_type": "writing_upgrade",
      "writing_tip": "可在考研大作文原因分析段替代 ...",
      "paragraph_seq": 0
    }}
  ]
}}"""
    res = provider.complete_json(CURATOR_SYSTEM_PROMPT, user_prompt, temperature=0.2)

    zh_map = {
        int(p.get("seq_no", -1)): str(p.get("zh_text", "")).strip()
        for p in res.get("paragraph_translations", [])
        if isinstance(p, dict)
    }
    paragraphs = [
        ParagraphPayload(seq_no=i, en_text=p, zh_text=zh_map.get(i, ""))
        for i, p in enumerate(candidate.paragraphs)
    ]
    vocab_items = [
        VocabPayload(
            lemma=str(v.get("lemma", "")).strip(),
            context_meaning=str(v.get("context_meaning", "")).strip(),
            is_polysemy=bool(v.get("is_polysemy", False)),
            context_note=str(v.get("context_note", "")).strip(),
        )
        for v in res.get("vocab_items", [])
        if isinstance(v, dict) and v.get("lemma")
    ]
    expressions = [
        ExpressionPayload(
            expression=str(e.get("expression", "")).strip(),
            meaning_zh=str(e.get("meaning_zh", "")).strip(),
            usage_type="writing_upgrade"
            if e.get("usage_type") == "writing_upgrade"
            else "reading_collocation",
            writing_tip=str(e.get("writing_tip", "")).strip(),
            paragraph_seq=int(e.get("paragraph_seq", 0)),
        )
        for e in res.get("expressions", [])
        if isinstance(e, dict) and e.get("expression")
    ]

    return ArticleImportPayload(
        title=candidate.title,
        title_zh=str(res.get("title_zh", "")).strip(),
        source_name=candidate.source_name,
        source_url=candidate.source_url,
        published_source_at=candidate.published_at,
        category=str(meta.get("category") or candidate.default_category),
        tier="intensive" if meta.get("tier") == "intensive" else "extensive",
        fit_exam1=int(meta.get("fit_exam1", 3)),
        fit_exam2=int(meta.get("fit_exam2", 3)),
        difficulty=int(meta.get("difficulty", 3)),
        editorial_note=str(meta.get("editorial_note", "")).strip(),
        full_translation=str(res.get("full_translation", "")).strip(),
        structure_summary=str(res.get("structure_summary", "")).strip(),
        paragraphs=paragraphs,
        vocab_items=vocab_items,
        expressions=expressions,
    )


def run_automated_daily_pipeline(
    db: Session,
    edition_date: str,
    target_count: int = 10,
    progress_cb: Optional[Callable[[str], None]] = None,
) -> dict:
    """
    Execute daily fetch + LLM curation.
    - If LLM_PROVIDER == antigravity: fetches candidates and returns handoff info for Antigravity.
    - If LLM_PROVIDER == gemini | deepseek: completes full 10-article pipeline and imports into DB.
    """
    def _log(msg: str) -> None:
        if progress_cb:
            progress_cb(msg)

    provider = get_llm_provider()
    existing_urls = {row[0] for row in db.query(Article.source_url).all()}

    _log(f"正在抓取 {edition_date} 外刊候选池...")
    cand_path, candidates = fetch_daily_candidates(
        edition_date=edition_date,
        exclude_urls=existing_urls,
    )
    if not candidates:
        raise RuntimeError("未能从外刊源抓取到可用候选文章，请检查网络连接。")

    if provider.name == "antigravity":
        _log(f"已抓取 {len(candidates)} 篇候选文章至 {cand_path}，等待本地 Antigravity 协作精编。")
        return {
            "mode": "antigravity_handoff",
            "edition_date": edition_date,
            "candidates_file": str(cand_path),
            "candidates_count": len(candidates),
            "message": (
                f"已成功抓取 {len(candidates)} 篇外刊候选至 {cand_path.name}。"
                "当前为本地 Antigravity 协作模式，可直接让 Antigravity 依据候选池生成今日 10 篇精读 JSON 并导入。"
            ),
        }

    if not provider.is_live_api_ready():
        raise RuntimeError(f"当前 LLM_PROVIDER={provider.name} 但未配置 API Key，请检查 .env 文件。")

    _log(f"正在使用 {provider.name} 从 {len(candidates)} 篇候选中精排 {target_count} 篇...")
    selected_meta = _llm_select_top10(provider, candidates, target_count=target_count)
    cand_map = {c.candidate_id: c for c in candidates}

    chosen_pairs: list[tuple[CandidateArticle, dict]] = []
    used_ids: set[str] = set()
    for meta in selected_meta:
        cid = meta.get("candidate_id")
        if cid in cand_map and cid not in used_ids:
            chosen_pairs.append((cand_map[cid], meta))
            used_ids.add(cid)

    # Top up if LLM returned fewer than target_count
    for c in candidates:
        if len(chosen_pairs) >= target_count:
            break
        if c.candidate_id not in used_ids:
            chosen_pairs.append(
                (
                    c,
                    {
                        "candidate_id": c.candidate_id,
                        "tier": "intensive" if len(chosen_pairs) < 2 else "extensive",
                        "category": c.default_category,
                        "fit_exam1": 3,
                        "fit_exam2": 3,
                        "difficulty": 3,
                        "editorial_note": "优质外刊拓展阅读",
                    },
                )
            )
            used_ids.add(c.candidate_id)

    processed_articles: list[ArticleImportPayload] = []
    total = len(chosen_pairs)
    for idx, (cand, meta) in enumerate(chosen_pairs, start=1):
        _log(f"[{provider.name}] 正在精加工第 {idx}/{total} 篇：{cand.title[:48]}...")
        try:
            art_payload = _llm_process_single_article(provider, cand, meta)
            processed_articles.append(art_payload)
        except Exception as exc:
            _log(f"第 {idx} 篇加工失败（已跳过）: {exc}")

    if not processed_articles:
        raise RuntimeError("所有文章加工均失败，请检查模型配额或网络。")

    edition = import_edition_payload(
        db,
        EditionImportPayload(
            edition_date=edition_date,
            provider_used=provider.name,
            source_fetched_count=len(candidates),
            articles=processed_articles,
        ),
    )
    _log(f"今日刊 {edition_date} 发布完成，共 {edition.article_count} 篇！")
    return {
        "mode": "automated_published",
        "edition_date": edition.edition_date,
        "provider_used": edition.provider_used,
        "article_count": edition.article_count,
    }
