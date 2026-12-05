"""
Hybrid selection lookup service:
  1. lookup_local(): <20ms offline ECDICT + Kaoyan real-exam freq + article pre-analyzed polysemy enrichment.
  2. lookup_ai():    Cache-backed contextual AI explanation (Gemini / DeepSeek live, or Antigravity assist fallback).
"""
from __future__ import annotations

import hashlib
import json
import re
from sqlalchemy.orm import Session

from app.db.models import ArticleParagraph, ArticleVocab, SelectionCache
from app.schemas.edition import (
    AILookupRequest,
    AILookupResponse,
    LocalLookupRequest,
    LocalLookupResponse,
)
from app.services.dictionary import get_dictionary_service
from app.services.llm_client import get_llm_provider


def _classify_selection(text: str) -> str:
    words = [w for w in re.split(r"\s+", text.strip()) if w]
    if len(words) <= 1:
        return "word"
    if len(words) <= 5:
        return "phrase"
    return "sentence"


def lookup_local(db: Session, req: LocalLookupRequest) -> LocalLookupResponse:
    dict_svc = get_dictionary_service()
    res = dict_svc.lookup(req.text)

    resp = LocalLookupResponse(
        query=req.text.strip(),
        lemma=res.lemma,
        found=res.found,
        provider=res.provider,
        phonetic=res.phonetic,
        pos=res.pos,
        translation_zh=res.translation_zh,
        definition_en=res.definition_en,
        is_kaoyan_syllabus=res.is_kaoyan_syllabus,
        kaoyan_real_freq=res.kaoyan_real_freq,
        corpus_freq_label=res.corpus_freq_label,
        exam_level=res.exam_level,
        collins=res.collins,
        oxford_3000=res.oxford_3000,
    )

    # Enrich with pre-computed article context meaning & polysemy note if available
    if req.article_id is not None and res.lemma:
        art_vocab = (
            db.query(ArticleVocab)
            .filter(
                ArticleVocab.article_id == req.article_id,
                ArticleVocab.lemma == res.lemma.lower(),
            )
            .first()
        )
        if art_vocab is not None:
            resp.article_context_meaning = art_vocab.context_meaning
            resp.is_polysemy = bool(art_vocab.is_polysemy)
            resp.context_note = art_vocab.context_note
            if not resp.found:
                resp.found = True
                resp.provider = "article_vocab"
                resp.pos = art_vocab.pos
                resp.translation_zh = art_vocab.context_meaning
                resp.exam_level = art_vocab.exam_level
                resp.kaoyan_real_freq = art_vocab.real_exam_freq
                resp.phonetic = art_vocab.phonetic

    return resp


def lookup_ai(db: Session, req: AILookupRequest) -> AILookupResponse:
    text = req.text.strip()
    lookup_type = _classify_selection(text)

    # Fetch paragraph fallback translation if article_id + paragraph_seq are given
    para_zh = ""
    para_en = req.paragraph_text.strip()
    if req.article_id is not None and req.paragraph_seq is not None:
        para = (
            db.query(ArticleParagraph)
            .filter(
                ArticleParagraph.article_id == req.article_id,
                ArticleParagraph.seq_no == req.paragraph_seq,
            )
            .first()
        )
        if para is not None:
            para_zh = para.zh_text or ""
            if not para_en:
                para_en = para.en_text

    # Check cache first
    raw_key = f"{req.article_id or 0}|{req.paragraph_seq if req.paragraph_seq is not None else -1}|{req.exam_type}|{text.lower()}"
    cache_key = hashlib.sha256(raw_key.encode("utf-8")).hexdigest()[:48]
    cached = db.query(SelectionCache).filter(SelectionCache.cache_key == cache_key).first()
    if cached is not None:
        data = json.loads(cached.ai_result_json)
        return AILookupResponse(
            query=text,
            lookup_type=cached.lookup_type,
            mode="cached",
            provider=cached.provider,
            meaning_zh=data.get("meaning_zh", ""),
            literal_zh=data.get("literal_zh", ""),
            is_polysemy=bool(data.get("is_polysemy", False)),
            polysemy_note=data.get("polysemy_note", ""),
            grammar_note=data.get("grammar_note", ""),
            exam_tip=data.get("exam_tip", ""),
            paragraph_zh_fallback=para_zh,
        )

    provider = get_llm_provider()
    exam_name = "考研英语（一）" if req.exam_type == 1 else "考研英语（二）"
    context_str = req.context_sentence.strip() or para_en

    if not provider.is_live_api_ready():
        # Local Antigravity collaborative assist mode (zero external API cost)
        vocab_hit_meaning = ""
        vocab_polysemy = False
        vocab_note = ""
        if lookup_type == "word" and req.article_id is not None:
            lemma = get_dictionary_service().lemmatize(text)
            av = (
                db.query(ArticleVocab)
                .filter(ArticleVocab.article_id == req.article_id, ArticleVocab.lemma == lemma)
                .first()
            )
            if av is not None:
                vocab_hit_meaning = av.context_meaning
                vocab_polysemy = bool(av.is_polysemy)
                vocab_note = av.context_note

        prompt_for_agy = (
            f"请以{exam_name}教研老师视角精解以下划选内容：\n"
            f"- 划选内容：{text}\n"
            f"- 所在语境：{context_str}\n"
            f"请指出：1) 在本句中的精准语境含义（若有熟词僻义请重点提示）；2) 语法结构与主干拆解；3) 考研阅读/写作迁移用法。"
        )
        return AILookupResponse(
            query=text,
            lookup_type=lookup_type,
            mode="antigravity_assist",
            provider=provider.name,
            meaning_zh=vocab_hit_meaning,
            is_polysemy=vocab_polysemy,
            polysemy_note=vocab_note,
            paragraph_zh_fallback=para_zh,
            antigravity_prompt=prompt_for_agy,
        )

    # Live Gemini / DeepSeek contextual explanation
    sys_prompt = (
        f"你是一位资深{exam_name}教研名师。请结合上下文，对用户划选的英文词/短语/长难句给出简洁精准的考研级解析。"
        "严格返回 JSON 格式。"
    )
    user_prompt = f"""划选类型：{lookup_type}
划选文本：{text}
所在语境：{context_str}

请返回严格 JSON：
{{
  "meaning_zh": "在当前语境下最准确流畅的中文释义/意译",
  "literal_zh": "偏直译（若为短语或长句，帮助看清结构；单词可留空）",
  "is_polysemy": false,
  "polysemy_note": "若存在考研常考熟词僻义，请点明常见义 vs 本文义；否则留空",
  "grammar_note": "词性/搭配或句法主干简析（1-2句话）",
  "exam_tip": "一句话考研阅读或写作应用提示"
}}"""
    ai_data = provider.complete_json(sys_prompt, user_prompt, temperature=0.15)

    db.add(
        SelectionCache(
            cache_key=cache_key,
            selected_text=text,
            lookup_type=lookup_type,
            provider=provider.name,
            ai_result_json=json.dumps(ai_data, ensure_ascii=False),
        )
    )
    db.commit()

    return AILookupResponse(
        query=text,
        lookup_type=lookup_type,
        mode="ai_live",
        provider=provider.name,
        meaning_zh=str(ai_data.get("meaning_zh", "")),
        literal_zh=str(ai_data.get("literal_zh", "")),
        is_polysemy=bool(ai_data.get("is_polysemy", False)),
        polysemy_note=str(ai_data.get("polysemy_note", "")),
        grammar_note=str(ai_data.get("grammar_note", "")),
        exam_tip=str(ai_data.get("exam_tip", "")),
        paragraph_zh_fallback=para_zh,
    )
