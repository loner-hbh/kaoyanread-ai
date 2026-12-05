import { sampleReader } from '../portable';
import { PortableAIHelp } from './PortableAIHelp';
import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Award,
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  History,
  Loader2,
  PenLine,
  Send,
  Sparkles,
  Volume2,
  XCircle,
} from 'lucide-react';
import { api } from '../api/client';
import type {
  ArticleDetail,
  ExamType,
  SummaryAttemptRecord,
  SummaryEvaluateResult,
} from '../types';
import { ttsEngine } from '../utils/tts';

interface SummaryCheckCardProps {
  article: ArticleDetail;
  examType: ExamType;
}

const HISTORY_STORAGE_KEY = 'kaoyanread_summary_history_v1';

function loadArticleAttempts(sourceUrl: string): SummaryAttemptRecord[] {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const all = JSON.parse(raw) as Record<string, SummaryAttemptRecord[]>;
    return all[sourceUrl] || [];
  } catch {
    return [];
  }
}

function saveArticleAttempts(sourceUrl: string, attempts: SummaryAttemptRecord[]): void {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    const all = raw ? (JSON.parse(raw) as Record<string, SummaryAttemptRecord[]>) : {};
    all[sourceUrl] = attempts.slice(0, 8);
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // ignore quota errors
  }
}

function scoreColor(score: number): { fg: string; bg: string } {
  if (score >= 88) return { fg: 'var(--accent-emerald)', bg: 'var(--accent-emerald-soft)' };
  if (score >= 75) return { fg: 'var(--accent-primary)', bg: 'var(--accent-primary-soft)' };
  if (score >= 60) return { fg: 'var(--accent-amber)', bg: 'var(--accent-amber-soft)' };
  return { fg: '#dc2626', bg: 'rgba(220, 38, 38, 0.12)' };
}

export function SummaryCheckCard({ article, examType }: SummaryCheckCardProps) {
  const [summaryLang, setSummaryLang] = useState<'auto' | 'zh' | 'en'>('auto');
  const [draft, setDraft] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempts, setAttempts] = useState<SummaryAttemptRecord[]>([]);
  const [activeAttemptId, setActiveAttemptId] = useState<string | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  // Reload per-article history when switching articles
  useEffect(() => {
    const saved = loadArticleAttempts(article.source_url);
    setAttempts(saved);
    setActiveAttemptId(saved[0]?.id ?? null);
    setDraft(saved[0]?.userSummary ?? '');
    setError(null);
  }, [article.source_url]);

  const activeAttempt = useMemo(
    () => attempts.find((a) => a.id === activeAttemptId) ?? null,
    [attempts, activeAttemptId]
  );

  const stats = useMemo(() => {
    const t = draft.trim();
    const zhChars = (t.match(/[\u4e00-\u9fff]/g) || []).length;
    const enWords = (t.match(/\b[A-Za-z]{1,}\b/g) || []).length;
    const likelyEn = summaryLang === 'en' || (summaryLang === 'auto' && enWords >= Math.max(6, zhChars * 2));
    return { zhChars, enWords, likelyEn };
  }, [draft, summaryLang]);

  const handleSubmit = async () => {
    if (draft.trim().length < 8) {
      setError('请至少写出 1–2 句完整的文章大意总结再提交批改。');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const articleText = article.paragraphs.map((p) => p.en_text).join('\n\n');
      const res: SummaryEvaluateResult = await api.evaluateSummary({
        article_id: article.id,
        article_title: article.title,
        article_text: articleText,
        structure_summary: article.structure_summary,
        article_vocab: article.vocab_items.map((v) => `${v.lemma}(${v.context_meaning})`),
        article_expressions: article.expressions.map((e) => `${e.expression}(${e.meaning_zh})`),
        user_summary: draft.trim(),
        summary_lang: summaryLang,
        exam_type: examType,
      });

      const record: SummaryAttemptRecord = {
        id: `${Date.now()}`,
        createdAt: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }),
        examType,
        userSummary: draft.trim(),
        result: res,
      };
      const updated = [record, ...attempts];
      setAttempts(updated);
      setActiveAttemptId(record.id);
      saveArticleAttempts(article.source_url, updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyPrompt = async (prompt: string) => {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 1800);
    } catch {
      // ignore
    }
  };

  if (sampleReader) {
    return (
      <section id="summary-check-section" className="mt-12 pt-8 border-t space-y-2">
        <h2 className="text-base font-bold">读后主旨总结</h2>
        <p className="text-sm">本版提供参考摘要供自评。自行部署完整工作台并配置模型后，可提交中英文摘要，查看评分、纠错建议和修改记录。</p>
        <PortableAIHelp />
      </section>
    );
  }
  const result = activeAttempt?.result ?? null;

  return (
    <section
      id="summary-check-section"
      className="mt-12 pt-8 border-t space-y-5"
      style={{ borderColor: 'var(--border-strong)' }}
    >
      {/* Card Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span
              className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
              style={{
                backgroundColor: 'var(--accent-primary)',
                color: '#fff',
              }}
            >
              <PenLine className="w-4 h-4" />
            </span>
            <h2 className="text-base sm:text-lg font-bold m-0">
              读后主旨总结 · 考研 AI 严苛精批
            </h2>
            <span
              className="text-[10px] font-semibold px-2 py-0.5 rounded-full"
              style={{
                backgroundColor: 'var(--accent-amber-soft)',
                color: 'var(--accent-amber)',
              }}
            >
              严格对标英语{examType === 1 ? '一' : '二'}阅卷
            </span>
          </div>
          <p className="text-xs m-0 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            读完后用<strong>中文</strong>（测主旨与逻辑理解）或<strong>英文</strong>（测理解 + 语法/中式英语/本文高分词迁移）概括本文大意，AI 教研专家直指硬伤、克制打分。
          </p>
        </div>

        {/* Language Mode Segmented Toggle */}
        <div
          className="flex items-center p-0.5 rounded-lg border text-xs font-medium shrink-0"
          style={{
            backgroundColor: 'var(--bg-muted)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          {(
            [
              { id: 'auto', label: '自动识别' },
              { id: 'zh', label: '中文总结' },
              { id: 'en', label: '英文精批' },
            ] as const
          ).map(({ id, label }) => {
            const active = summaryLang === id;
            return (
              <button
                key={id}
                onClick={() => setSummaryLang(id)}
                className="px-2.5 py-1 rounded-md cursor-pointer transition-all whitespace-nowrap"
                style={{
                  backgroundColor: active ? 'var(--bg-elevated)' : 'transparent',
                  color: active ? 'var(--accent-primary)' : 'var(--text-secondary)',
                }}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Input Area */}
      <div
        className="rounded-2xl border p-3.5 sm:p-4 space-y-3"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          rows={4}
          placeholder={
            summaryLang === 'en'
              ? 'Write a 60–120 word English summary capturing the main argument, key turning points, and the author’s stance...'
              : '请用自己的话总结文章的核心论点、关键转折与作者态度（支持中文 80–150 字，或英文 60–120 词，英文将额外开启语法与考研写作精批）...'
          }
          className="w-full bg-transparent outline-none resize-y text-sm leading-relaxed"
          style={{ color: 'var(--text-primary)' }}
        />

        <div
          className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t text-xs"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-3" style={{ color: 'var(--text-muted)' }}>
            <span>
              当前：
              {stats.likelyEn
                ? `${stats.enWords} 英文词（建议 60–120 词）`
                : `${stats.zhChars} 字（建议 80–150 字）`}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {draft.trim().length > 0 && (
              <button
                onClick={() => setDraft('')}
                className="px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer hover:opacity-80"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                清空
              </button>
            )}
            <button
              onClick={handleSubmit}
              disabled={submitting || draft.trim().length < 8}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer hover:opacity-90 disabled:opacity-50"
              style={{ backgroundColor: 'var(--accent-primary)' }}
            >
              {submitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  教研批改中...
                </>
              ) : (
                <>
                  <Send className="w-3.5 h-3.5" />
                  提交 AI 严苛评分
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl text-xs text-red-600 bg-red-500/10 border border-red-500/20">
          {error}
        </div>
      )}

      {/* Attempt History Strip (track score improvement across revisions!) */}
      {attempts.length > 0 && (
        <div className="flex items-center gap-1.5 flex-wrap text-xs">
          <span
            className="inline-flex items-center gap-1 mr-1"
            style={{ color: 'var(--text-muted)' }}
          >
            <History className="w-3.5 h-3.5" />
            批改记录：
          </span>
          {attempts.map((att, idx) => {
            const revNo = attempts.length - idx;
            const active = att.id === activeAttemptId;
            return (
              <button
                key={att.id}
                onClick={() => {
                  setActiveAttemptId(att.id);
                  setDraft(att.userSummary);
                }}
                className="px-2.5 py-1 rounded-lg border cursor-pointer transition-all"
                style={{
                  backgroundColor: active ? 'var(--accent-primary-soft)' : 'var(--bg-surface)',
                  borderColor: active ? 'var(--accent-primary)' : 'var(--border-subtle)',
                  color: active ? 'var(--accent-primary)' : 'var(--text-secondary)',
                }}
              >
                第{revNo}稿 ·{' '}
                <strong>
                  {att.result.mode === 'ai_live' ? `${att.result.overall_score}分` : '协作版'}
                </strong>{' '}
                ({att.result.language_detected === 'en' ? '英' : '中'})
              </button>
            );
          })}
        </div>
      )}

      {/* Evaluation Report */}
      {result && (
        <div
          className="rounded-2xl border p-4 sm:p-5 space-y-5"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-strong)',
          }}
        >
          {result.mode === 'antigravity_assist' ? (
            <div className="space-y-3 text-xs">
              <div className="font-semibold text-sm">{result.kaoyan_band}</div>
              <p className="m-0 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                {result.overall_comment}
              </p>
              {result.antigravity_prompt && (
                <button
                  onClick={() => handleCopyPrompt(result.antigravity_prompt)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border font-medium cursor-pointer"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-strong)',
                  }}
                >
                  {copiedPrompt ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                      已复制严苛批改 Prompt，请贴给 Antigravity
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      一键复制教研批改 Prompt
                    </>
                  )}
                </button>
              )}
            </div>
          ) : (
            <>
              {/* Score Header */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-4 pb-4 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                <div
                  className="w-20 h-20 rounded-2xl flex flex-col items-center justify-center shrink-0"
                  style={{
                    backgroundColor: scoreColor(result.overall_score).bg,
                    color: scoreColor(result.overall_score).fg,
                  }}
                >
                  <span className="text-3xl font-extrabold leading-none">
                    {result.overall_score}
                  </span>
                  <span className="text-[10px] font-medium mt-1 opacity-85">/ 100 分</span>
                </div>

                <div className="space-y-1.5 min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-full"
                      style={{
                        backgroundColor: scoreColor(result.overall_score).bg,
                        color: scoreColor(result.overall_score).fg,
                      }}
                    >
                      <Award className="w-3.5 h-3.5" />
                      {result.kaoyan_band}
                    </span>
                    <span
                      className="text-[11px] px-2 py-0.5 rounded-full"
                      style={{ backgroundColor: 'var(--bg-muted)', color: 'var(--text-secondary)' }}
                    >
                      {result.language_detected === 'en' ? '英文读写双维精批' : '中文主旨理解评分'} ·{' '}
                      {result.provider}
                    </span>
                  </div>
                  <p className="m-0 text-xs sm:text-[13px] leading-relaxed" style={{ color: 'var(--text-primary)' }}>
                    {result.overall_comment}
                  </p>
                </div>
              </div>

              {/* Dimension Breakdown Bars */}
              {result.dimension_scores.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {result.dimension_scores.map((dim) => {
                    const pct = Math.min(100, Math.round((dim.score / Math.max(1, dim.max_score)) * 100));
                    return (
                      <div
                        key={dim.name}
                        className="p-3 rounded-xl border space-y-1.5"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      >
                        <div className="flex items-center justify-between text-xs font-semibold">
                          <span>{dim.name}</span>
                          <span style={{ color: 'var(--accent-primary)' }}>
                            {dim.score} / {dim.max_score}
                          </span>
                        </div>
                        <div
                          className="h-1.5 rounded-full overflow-hidden"
                          style={{ backgroundColor: 'var(--bg-muted)' }}
                        >
                          <div
                            className="h-full rounded-full transition-all"
                            style={{
                              width: `${pct}%`,
                              backgroundColor:
                                pct >= 80
                                  ? 'var(--accent-emerald)'
                                  : pct >= 60
                                  ? 'var(--accent-primary)'
                                  : 'var(--accent-amber)',
                            }}
                          />
                        </div>
                        {dim.comment && (
                          <div className="text-[11.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                            {dim.comment}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Content Diagnosis: Strengths / Missing Points / Misunderstandings */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                {result.strengths.length > 0 && (
                  <div
                    className="p-3 rounded-xl border space-y-1.5"
                    style={{
                      backgroundColor: 'var(--accent-emerald-soft)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <div
                      className="font-semibold flex items-center gap-1"
                      style={{ color: 'var(--accent-emerald)' }}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      抓住的核心要点
                    </div>
                    <ul className="m-0 pl-4 space-y-1" style={{ color: 'var(--text-primary)' }}>
                      {result.strengths.map((s, i) => (
                        <li key={i}>{s}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {(result.missing_points.length > 0 || result.misunderstandings.length > 0) && (
                  <div
                    className="p-3 rounded-xl border space-y-2"
                    style={{
                      backgroundColor: 'var(--accent-amber-soft)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    {result.missing_points.length > 0 && (
                      <div className="space-y-1">
                        <div
                          className="font-semibold flex items-center gap-1"
                          style={{ color: 'var(--accent-amber)' }}
                        >
                          <AlertCircle className="w-3.5 h-3.5" />
                          遗漏的关键信息 / 转折
                        </div>
                        <ul className="m-0 pl-4 space-y-1" style={{ color: 'var(--text-primary)' }}>
                          {result.missing_points.map((m, i) => (
                            <li key={i}>{m}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {result.misunderstandings.length > 0 && (
                      <div className="space-y-1 pt-1 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                        <div className="font-semibold flex items-center gap-1 text-red-600">
                          <XCircle className="w-3.5 h-3.5" />
                          理解偏差 / 过度推断警示
                        </div>
                        <ul className="m-0 pl-4 space-y-1" style={{ color: 'var(--text-primary)' }}>
                          {result.misunderstandings.map((u, i) => (
                            <li key={i}>{u}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* English-Only Deep Diagnosis: Grammar & Chinglish Diffs */}
              {result.grammar_issues.length > 0 && (
                <div className="space-y-2.5">
                  <div className="text-xs font-bold flex items-center gap-1.5 text-red-600">
                    <Edit3 className="w-4 h-4" />
                    语法、搭配与中式英语逐条精批（{result.grammar_issues.length} 处）
                  </div>
                  <div className="space-y-2">
                    {result.grammar_issues.map((g, idx) => (
                      <div
                        key={idx}
                        className="p-3 rounded-xl border space-y-1.5 text-xs"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      >
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-red-500/12 text-red-600">
                            {g.issue_type}
                          </span>
                        </div>
                        <div className="font-editorial text-[13px] space-y-1">
                          <div className="line-through text-red-600/90">{g.original}</div>
                          <div className="font-medium flex items-start gap-1" style={{ color: 'var(--accent-emerald)' }}>
                            <ArrowRight className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            <span>{g.corrected}</span>
                          </div>
                        </div>
                        {g.explanation && (
                          <div className="text-[11.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                            {g.explanation}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* English-Only Deep Diagnosis: Article Vocabulary Transfer Upgrades */}
              {result.vocab_upgrades.length > 0 && (
                <div className="space-y-2.5">
                  <div
                    className="text-xs font-bold flex items-center gap-1.5"
                    style={{ color: 'var(--accent-primary)' }}
                  >
                    <Sparkles className="w-4 h-4" />
                    考研词汇升级与本文表达迁移
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {result.vocab_upgrades.map((v, idx) => (
                      <div
                        key={idx}
                        className="p-3 rounded-xl border space-y-1 text-xs"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      >
                        <div className="flex items-center gap-1.5 flex-wrap font-editorial">
                          <span style={{ color: 'var(--text-muted)' }}>{v.used}</span>
                          <ArrowRight className="w-3 h-3" style={{ color: 'var(--accent-primary)' }} />
                          <strong style={{ color: 'var(--accent-primary)' }}>{v.suggested}</strong>
                          {v.from_article && (
                            <span
                              className="font-sans text-[10px] px-1.5 py-0.5 rounded font-semibold"
                              style={{
                                backgroundColor: 'var(--accent-amber-soft)',
                                color: 'var(--accent-amber)',
                              }}
                            >
                              本文原词迁移
                            </span>
                          )}
                        </div>
                        {v.reason && (
                          <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                            {v.reason}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Polished & Model Answers */}
              <div className="space-y-3">
                {result.polished_version && (
                  <div
                    className="p-3.5 rounded-xl border space-y-1.5"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold" style={{ color: 'var(--accent-primary)' }}>
                        基于您原稿的微调高分版
                      </span>
                      <button
                        onClick={() => ttsEngine.speakSnippet(result.polished_version)}
                        className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-md border cursor-pointer hover:opacity-80"
                        style={{
                          backgroundColor: 'var(--bg-elevated)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--accent-primary)',
                        }}
                      >
                        <Volume2 className="w-3 h-3" />
                        朗读
                      </button>
                    </div>
                    <p className="m-0 font-editorial text-[13.5px] leading-relaxed">
                      {result.polished_version}
                    </p>
                  </div>
                )}

                {result.model_answer && (
                  <div
                    className="p-3.5 rounded-xl border space-y-1.5"
                    style={{
                      backgroundColor: 'var(--accent-primary-soft)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold" style={{ color: 'var(--accent-primary)' }}>
                        考研满分参考摘要（{result.language_detected === 'en' ? '英文示范' : '中文示范'}）
                      </span>
                      {result.language_detected === 'en' && (
                        <button
                          onClick={() => ttsEngine.speakSnippet(result.model_answer)}
                          className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-md border cursor-pointer hover:opacity-80"
                          style={{
                            backgroundColor: 'var(--bg-elevated)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--accent-primary)',
                          }}
                        >
                          <Volume2 className="w-3 h-3" />
                          朗读范文
                        </button>
                      )}
                    </div>
                    <p
                      className={`m-0 leading-relaxed ${
                        result.language_detected === 'en' ? 'font-editorial text-[13.5px]' : 'text-[13px]'
                      }`}
                    >
                      {result.model_answer}
                    </p>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
