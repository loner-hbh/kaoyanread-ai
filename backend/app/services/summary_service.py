"""
Strict Kaoyan English reading comprehension & summary AI grading service.
Evaluates student Chinese or English summaries with zero grade inflation,
returning structured diagnostic scores, grammar/Chinglish diffs, and article-vocab transfer upgrades.
"""
from __future__ import annotations

import re
from sqlalchemy.orm import Session, selectinload

from app.db.models import Article
from app.schemas.edition import (
    GrammarIssueItem,
    SummaryDimensionScore,
    SummaryEvaluateRequest,
    SummaryEvaluateResponse,
    VocabUpgradeItem,
)
from app.services.llm_client import get_llm_provider


def detect_summary_language(text: str, hint: str = "auto") -> str:
    if hint in ("zh", "en"):
        return hint
    zh_chars = len(re.findall(r"[\u4e00-\u9fff]", text))
    en_words = len(re.findall(r"\b[A-Za-z]{2,}\b", text))
    return "en" if en_words >= max(6, zh_chars * 2) else "zh"


def _band_from_score(score: int) -> str:
    if score >= 88:
        return "考研一档（优秀）"
    if score >= 75:
        return "考研二档（良好）"
    if score >= 60:
        return "考研三档（及格·有明显提升空间）"
    return "考研四档（未达标·需重点复盘）"


def evaluate_article_summary(db: Session, req: SummaryEvaluateRequest) -> SummaryEvaluateResponse:
    summary_text = req.user_summary.strip()
    lang = detect_summary_language(summary_text, req.summary_lang)
    exam_name = "考研英语（一）" if req.exam_type == 1 else "考研英语（二）"

    title = req.article_title.strip()
    article_text = req.article_text.strip()
    structure_summary = req.structure_summary.strip()
    vocab_list = list(req.article_vocab)
    expr_list = list(req.article_expressions)

    if req.article_id is not None and not article_text:
        art = (
            db.query(Article)
            .options(
                selectinload(Article.paragraphs),
                selectinload(Article.vocab_items),
                selectinload(Article.expressions),
            )
            .filter(Article.id == req.article_id)
            .first()
        )
        if art is not None:
            title = art.title
            article_text = "\n\n".join(p.en_text for p in art.paragraphs)
            structure_summary = art.structure_summary
            vocab_list = [f"{v.lemma}({v.context_meaning})" for v in art.vocab_items[:14]]
            expr_list = [f"{e.expression}({e.meaning_zh})" for e in art.expressions[:8]]

    # Trim article text conservatively to keep token usage lean
    article_excerpt = article_text[:4500]
    provider = get_llm_provider()

    if lang == "zh":
        rubric_prompt = f"""你是极其严谨的{exam_name}阅卷组教研专家。请严格按考研阅读理解主旨题标准，对学生提交的【中文文章大意总结】进行客观、克制打分（切忌虚高给分；普通合格总结应在 65-78 分，漏掉核心转折或误判作者态度须严扣分，90 分以上仅给几乎无懈可击的总结）。

评分维度（满分 100）：
1. 主旨与核心论点准确度（满分 40）
2. 关键论据与行文转折覆盖度（满分 35）
3. 作者态度把握与客观性（满分 25，严查脑补/过度推断/以偏概全）

文章标题：{title}
行文脉络参考：{structure_summary}
英文原文：
{article_excerpt}

学生提交的中文总结：
{summary_text}

请严格返回如下 JSON：
{{
  "overall_score": 74,
  "overall_comment": "2-3句直指核心问题的专业总评",
  "dimension_scores": [
    {{"name": "主旨与核心论点", "score": 30, "max_score": 40, "comment": "精准指出得分与扣分点"}},
    {{"name": "关键论据与逻辑转折", "score": 25, "max_score": 35, "comment": "..."}},
    {{"name": "作者态度与客观性", "score": 19, "max_score": 25, "comment": "..."}}
  ],
  "strengths": ["准确抓住的要点1"],
  "missing_points": ["漏掉的关键转折或论据1", "漏掉的要点2"],
  "misunderstandings": ["过度推断或理解偏差（若无则返回空数组）"],
  "model_answer": "一段100-150字的考研满分示范中文大意总结"
}}"""
    else:
        rubric_prompt = f"""你是极其严谨的{exam_name}阅卷组核心教研专家。请严格对标考研阅卷标准，对学生提交的【英文文章大意总结】进行双维度（阅读理解 + 英语写作）严苛精批，直指所有语法、搭配、中式英语和主旨偏差硬伤（给分务必克制：有明显语法错误一般不超过 75 分，主旨残缺且语法较多在 55-68 分，90+ 仅授予接近母语学术水准且主旨精准的佳作）。

评分维度（满分 100）：
1. 内容准确与主旨完整（满分 35）：主旨、核心转折、作者立场是否准确无脑补。
2. 语法精准度（满分 25）：严查主谓一致、时态语态、冠词单复数、从句引导词、非谓语、中式直译（Chinglish）。
3. 词汇质量与本文表达迁移（满分 20）：指出低级重复词，优先结合本文刚学过的词汇/地道表达给出升级替换。
4. 句式多样性与衔接连贯（满分 20）：评估句子结构层次与逻辑衔接词。

文章标题：{title}
行文脉络参考：{structure_summary}
本文核心考研词：{", ".join(vocab_list)}
本文地道表达：{", ".join(expr_list)}
英文原文：
{article_excerpt}

学生提交的英文总结：
{summary_text}

请严格返回如下 JSON：
{{
  "overall_score": 71,
  "overall_comment": "2-3句直指核心短板的专业教研总评",
  "dimension_scores": [
    {{"name": "内容与主旨准确度", "score": 26, "max_score": 35, "comment": "..."}},
    {{"name": "语法精准度", "score": 17, "max_score": 25, "comment": "..."}},
    {{"name": "词汇与本文表达迁移", "score": 14, "max_score": 20, "comment": "..."}},
    {{"name": "句式与逻辑衔接", "score": 14, "max_score": 20, "comment": "..."}}
  ],
  "strengths": ["亮点1"],
  "missing_points": ["漏掉的核心论点或转折1"],
  "misunderstandings": ["理解偏差或过度推断（若无则空数组）"],
  "grammar_issues": [
    {{
      "original": "学生原句中的错误片段",
      "corrected": "地道正确的修改表达",
      "issue_type": "主谓一致 / 时态语态 / 中式英语 / 冠词搭配 / 从句结构 等",
      "explanation": "清晰指出考研语法考点与扣分原因"
    }}
  ],
  "vocab_upgrades": [
    {{
      "used": "学生用到的平庸/低级表达",
      "suggested": "更高级的考研替换词或本文地道表达",
      "from_article": true,
      "reason": "说明替换后如何提升得分档次"
    }}
  ],
  "polished_version": "基于学生原稿思路修正语法并微调升级后的高分改写版（英文）",
  "model_answer": "一篇80-110词的考研英语满分示范英文摘要（自然融入本文高分表达）"
}}"""

    if not provider.is_live_api_ready():
        return SummaryEvaluateResponse(
            mode="antigravity_assist",
            provider=provider.name,
            language_detected="en" if lang == "en" else "zh",
            overall_score=0,
            kaoyan_band="本地 Antigravity 协作模式",
            overall_comment="当前未配置在线 API Key，请一键复制下方完整教研批改指令粘贴给 Antigravity 获取深度评分。",
            antigravity_prompt=rubric_prompt,
        )

    sys_prompt = (
        f"你是权威且极其严格的{exam_name}阅卷与教研专家。"
        "你必须严格按照要求返回合法 JSON，评分克制真实，切忌泛泛夸奖。"
    )
    data = provider.complete_json(sys_prompt, rubric_prompt, temperature=0.15)
    score = max(0, min(100, int(data.get("overall_score", 0))))

    dims = [
        SummaryDimensionScore(
            name=str(d.get("name", "")),
            score=int(d.get("score", 0)),
            max_score=int(d.get("max_score", 25)),
            comment=str(d.get("comment", "")),
        )
        for d in data.get("dimension_scores", [])
        if isinstance(d, dict)
    ]
    g_issues = [
        GrammarIssueItem(
            original=str(g.get("original", "")),
            corrected=str(g.get("corrected", "")),
            issue_type=str(g.get("issue_type", "语法问题")),
            explanation=str(g.get("explanation", "")),
        )
        for g in data.get("grammar_issues", [])
        if isinstance(g, dict) and g.get("original")
    ]
    v_upgrades = [
        VocabUpgradeItem(
            used=str(v.get("used", "")),
            suggested=str(v.get("suggested", "")),
            from_article=bool(v.get("from_article", False)),
            reason=str(v.get("reason", "")),
        )
        for v in data.get("vocab_upgrades", [])
        if isinstance(v, dict) and v.get("used")
    ]

    return SummaryEvaluateResponse(
        mode="ai_live",
        provider=provider.name,
        language_detected="en" if lang == "en" else "zh",
        overall_score=score,
        kaoyan_band=_band_from_score(score),
        overall_comment=str(data.get("overall_comment", "")),
        dimension_scores=dims,
        strengths=[str(x) for x in data.get("strengths", []) if x],
        missing_points=[str(x) for x in data.get("missing_points", []) if x],
        misunderstandings=[str(x) for x in data.get("misunderstandings", []) if x],
        grammar_issues=g_issues,
        vocab_upgrades=v_upgrades,
        polished_version=str(data.get("polished_version", "")),
        model_answer=str(data.get("model_answer", "")),
    )
