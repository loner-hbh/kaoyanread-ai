import { translateSampleSelection } from '../utils/demoReading';
import { publicDemo, sampleReader } from '../portable';
import { PortableAIHelp } from './PortableAIHelp';
import { useState } from 'react';
import {
  AlertTriangle,
  BookMarked,
  Check,
  Copy,
  FileSearch,
  Loader2,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import type { AILookupResult, LocalLookupResult } from '../types';
import { ttsEngine } from '../utils/tts';

export interface ActiveSelection {
  text: string;
  paragraphSeq: number;
  paragraphText: string;
  startOffset?: number;
  contextSentence?: string;
  rect: { top: number; left: number; bottom: number; width: number };
  isSingleWord: boolean;
}

interface SelectionPopoverProps {
  selection: ActiveSelection | null;
  paragraphTranslation?: string;
  localResult: LocalLookupResult | null;
  localLoading: boolean;
  aiResult: AILookupResult | null;
  aiLoading: boolean;
  aiError: string | null;
  onRequestAI: () => void;
  onRequestSentenceAI: () => void;
  onClose: () => void;
}

export function SelectionPopover({
  selection,
  paragraphTranslation,
  localResult,
  localLoading,
  aiResult,
  aiLoading,
  aiError,
  onRequestAI,
  onRequestSentenceAI,
  onClose,
}: SelectionPopoverProps) {
  const [copied, setCopied] = useState(false);

  if (!selection) return null;

  const playSelection = (accent?: 'en-US' | 'en-GB') =>
    ttsEngine.speakSnippet(selection.text, accent, selection);
  const selectedTranslation = publicDemo && !selection.isSingleWord
    ? translateSampleSelection(selection, paragraphTranslation || '')
    : null;

  // Treat both narrow phones AND coarse-pointer touch tablets (iPad landscape/portrait)
  // as bottom-sheet presentation so we never collide with iPadOS Safari's native selection bar.
  const isTouchOrSmall =
    typeof window !== 'undefined' &&
    (window.innerWidth < 768 || window.matchMedia('(pointer: coarse)').matches);

  const popoverWidth = 400;
  let style: React.CSSProperties = {};
  if (!isTouchOrSmall) {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const rawLeft = selection.rect.left + selection.rect.width / 2 - popoverWidth / 2;
    const left = Math.max(16, Math.min(vw - popoverWidth - 16, rawLeft));
    const placeAbove = selection.rect.bottom + 340 > vh && selection.rect.top > 300;
    style = {
      position: 'fixed',
      left,
      width: popoverWidth,
      ...(placeAbove
        ? { bottom: vh - selection.rect.top + 14 }
        : { top: selection.rect.bottom + 14 }),
      maxHeight: '62vh',
    };
  }

  const wordCount = selection.text.split(/\s+/).filter(Boolean).length;

  const handleCopyPrompt = async (prompt: string) => {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div
      data-selection-popover="true"
      className={
        isTouchOrSmall
          ? 'fixed inset-x-0 md:inset-x-auto md:left-1/2 md:-translate-x-1/2 md:w-[560px] bottom-0 md:bottom-4 z-50 rounded-t-2xl md:rounded-2xl border-t md:border shadow-2xl max-h-[68vh] flex flex-col'
          : 'z-50 rounded-2xl border shadow-2xl flex flex-col'
      }
      style={{
        ...style,
        backgroundColor: 'var(--bg-elevated)',
        borderColor: 'var(--border-strong)',
        color: 'var(--text-primary)',
      }}
      onMouseDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {/* Header */}
      <div
        className="flex items-start justify-between gap-2 px-4 py-3 border-b shrink-0"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="min-w-0">
          {selection.isSingleWord ? (
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-editorial font-bold text-base break-words">
                {localResult?.lemma || selection.text}
              </span>
              {localResult?.lemma &&
                localResult.lemma !== selection.text.toLowerCase() && (
                  <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    (原文: {selection.text})
                  </span>
                )}
              {localResult?.phonetic && (
                <span className="text-xs font-mono" style={{ color: 'var(--text-secondary)' }}>
                  /{localResult.phonetic}/
                </span>
              )}
              <div className="inline-flex items-center gap-1">
                <button
                  onClick={() =>
                    playSelection('en-US')
                  }
                  className="inline-flex items-center gap-0.5 text-[11px] px-1.5 py-0.5 rounded-md border cursor-pointer hover:opacity-80"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--accent-primary)',
                  }}
                  title={publicDemo ? "播放随刊美音录音" : "美音真人发音（离线自动降级本机语音）"}
                >
                  <Volume2 className="w-3 h-3" />
                  <span>美</span>
                </button>
                <button
                  onClick={() =>
                    playSelection('en-GB')
                  }
                  className="inline-flex items-center gap-0.5 text-[11px] px-1.5 py-0.5 rounded-md border cursor-pointer hover:opacity-80"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--accent-primary)',
                  }}
                  title={publicDemo ? "播放随刊英音录音" : "英音真人发音（离线自动降级本机语音）"}
                >
                  <Volume2 className="w-3 h-3" />
                  <span>英</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2 flex-wrap">
              <span
                className="text-xs font-semibold px-2 py-0.5 rounded-md"
                style={{
                  backgroundColor: 'var(--accent-primary-soft)',
                  color: 'var(--accent-primary)',
                }}
              >
                {wordCount <= 5 ? '短语精解' : '长难句精解'}
              </span>
              <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                共 {wordCount} 词
              </span>
              <button
                onClick={() => playSelection()}
                className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-md border cursor-pointer hover:opacity-80"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--accent-primary)',
                }}
                title="朗读所选短语/句子（短语优先真人发音，长句走连读引擎）"
              >
                <Volume2 className="w-3 h-3" />
                <span>朗读</span>
              </button>
            </div>
          )}

          {/* Badges: Exam level + Real exam freq + Corpus freq */}
          {selection.isSingleWord && localResult?.found && (
            <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
              {localResult.exam_level && (
                <span
                  className="text-[10px] font-semibold px-1.5 py-0.5 rounded"
                  style={{
                    backgroundColor: 'var(--accent-primary-soft)',
                    color: 'var(--accent-primary)',
                  }}
                >
                  {localResult.exam_level}
                </span>
              )}
              {localResult.kaoyan_real_freq > 0 && (
                <span
                  className="text-[10px] font-semibold px-1.5 py-0.5 rounded"
                  style={{
                    backgroundColor: 'var(--accent-amber-soft)',
                    color: 'var(--accent-amber)',
                  }}
                >
                  真题考频 {localResult.kaoyan_real_freq} 次
                </span>
              )}
              {localResult.corpus_freq_label && (
                <span
                  className="text-[10px] px-1.5 py-0.5 rounded"
                  style={{
                    backgroundColor: 'var(--bg-muted)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  {localResult.corpus_freq_label}
                </span>
              )}
            </div>
          )}
        </div>

        <button
          onClick={onClose}
          className="p-1.5 rounded-lg hover:opacity-75 shrink-0 cursor-pointer"
          style={{ color: 'var(--text-muted)' }}
          aria-label="关闭弹窗"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Body */}
      <div className="p-4 scroll-pane safe-bottom space-y-3 text-sm">
        {/* Editorial quote strip for multi-word phrase / sentence selections */}
        {!selection.isSingleWord && (
          <blockquote
            className="m-0 px-3 py-2 rounded-r-xl border-l-2 font-editorial italic text-[13.5px] leading-relaxed"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--accent-primary)',
              color: 'var(--text-secondary)',
            }}
          >
            “{selection.text}”
          </blockquote>
        )}

        {selectedTranslation && (
          <div className="space-y-2 text-sm">
            {selectedTranslation.phrase && <p><strong>短语释义</strong>　{selectedTranslation.phrase}</p>}
            <strong className="text-xs">所在句译文</strong>
            {selectedTranslation.sentences.map((sentence, i) => <p key={i}>{sentence}</p>)}
          </div>
        )}

        {/* Local Dictionary Instant Result */}
        {selection.isSingleWord && (
          <div className="space-y-2">
            {localLoading ? (
              <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                查询本地离线词典...
              </div>
            ) : localResult?.found ? (
              <>
                {(localResult.article_context_meaning || localResult.is_polysemy) && (
                  <div
                    className="p-2.5 rounded-xl border text-xs space-y-1"
                    style={{
                      backgroundColor: localResult.is_polysemy
                        ? 'var(--accent-amber-soft)'
                        : 'var(--accent-primary-soft)',
                      borderColor: localResult.is_polysemy
                        ? 'var(--accent-amber)'
                        : 'var(--accent-primary)',
                    }}
                  >
                    <div
                      className="font-semibold flex items-center gap-1"
                      style={{
                        color: localResult.is_polysemy
                          ? 'var(--accent-amber)'
                          : 'var(--accent-primary)',
                      }}
                    >
                      {localResult.is_polysemy ? (
                        <AlertTriangle className="w-3.5 h-3.5" />
                      ) : (
                        <BookMarked className="w-3.5 h-3.5" />
                      )}
                      {localResult.is_polysemy ? '考研熟词僻义 · 本文语境义' : '本文语境释义'}
                    </div>
                    <div className="font-medium text-[13px]">
                      {localResult.article_context_meaning}
                    </div>
                    {localResult.context_note && (
                      <div style={{ color: 'var(--text-secondary)' }}>
                        {localResult.context_note}
                      </div>
                    )}
                  </div>
                )}

                <div className="whitespace-pre-line leading-relaxed text-[13px]">
                  {localResult.translation_zh}
                </div>
                {localResult.definition_en && (
                  <div
                    className="text-xs whitespace-pre-line leading-relaxed pt-1 border-t"
                    style={{
                      color: 'var(--text-secondary)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    {localResult.definition_en}
                  </div>
                )}
                <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                  离线词库：{localResult.provider}
                </div>
              </>
            ) : (
              <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                {sampleReader ? '随刊词条中没有这个词。' : '本地词库未命中该词，可点击下方按钮使用 AI 语境解析。'}
              </div>
            )}
          </div>
        )}

        {/* AI Contextual Explanation Section */}
        <div
          className="pt-2 border-t space-y-2"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          {sampleReader && !publicDemo && <PortableAIHelp />}
          {!sampleReader && !aiResult && !aiLoading && (
            <div className="flex flex-wrap gap-2">
              <button
                onClick={onRequestAI}
                className="flex-1 min-w-[140px] py-2 px-3 rounded-xl text-xs font-medium flex items-center justify-center gap-1.5 transition-opacity hover:opacity-90 cursor-pointer"
                style={{
                  backgroundColor: 'var(--accent-primary)',
                  color: '#fff',
                }}
              >
                <Sparkles className="w-3.5 h-3.5" />
                {selection.isSingleWord ? 'AI 语境精解该词' : 'AI 解析所选短语 / 长难句'}
              </button>

              {selection.isSingleWord && selection.contextSentence && (
                <button
                  onClick={onRequestSentenceAI}
                  className="flex-1 min-w-[140px] py-2 px-3 rounded-xl border text-xs font-medium flex items-center justify-center gap-1.5 transition-opacity hover:opacity-90 cursor-pointer"
                  style={{
                    backgroundColor: 'var(--accent-amber-soft)',
                    borderColor: 'var(--accent-amber)',
                    color: 'var(--accent-amber)',
                  }}
                >
                  <FileSearch className="w-3.5 h-3.5" />
                  AI 拆解所在整句
                </button>
              )}
            </div>
          )}

          {aiLoading && (
            <div
              className="flex items-center gap-2 text-xs py-2"
              style={{ color: 'var(--text-secondary)' }}
            >
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              正在结合所在段落语境解析...
            </div>
          )}

          {aiError && (
            <div className="text-xs text-red-500 bg-red-500/10 p-2.5 rounded-lg">{aiError}</div>
          )}

          {aiResult && (
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span
                  className="font-semibold inline-flex items-center gap-1"
                  style={{ color: 'var(--accent-primary)' }}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {aiResult.mode === 'antigravity_assist'
                    ? '本地 Antigravity 语境辅助'
                    : aiResult.mode === 'cached'
                    ? `AI 语境精解 (${aiResult.provider} · 缓存)`
                    : `AI 语境精解 (${aiResult.provider})`}
                </span>
                {selection.isSingleWord && selection.contextSentence && (
                  <button
                    onClick={onRequestSentenceAI}
                    className="text-[11px] underline cursor-pointer shrink-0"
                    style={{ color: 'var(--accent-amber)' }}
                  >
                    拆解所在整句 →
                  </button>
                )}
              </div>

              {aiResult.meaning_zh && (
                <div className="text-[13.5px] font-medium leading-relaxed">
                  {aiResult.meaning_zh}
                </div>
              )}

              {aiResult.literal_zh && (
                <div style={{ color: 'var(--text-secondary)' }}>
                  <span className="font-semibold">结构直译：</span>
                  {aiResult.literal_zh}
                </div>
              )}

              {aiResult.polysemy_note && (
                <div
                  className="p-2 rounded-lg"
                  style={{
                    backgroundColor: 'var(--accent-amber-soft)',
                    color: 'var(--accent-amber)',
                  }}
                >
                  <span className="font-semibold">熟词僻义：</span>
                  {aiResult.polysemy_note}
                </div>
              )}

              {aiResult.grammar_note && (
                <div style={{ color: 'var(--text-secondary)' }}>
                  <span className="font-semibold">句法/搭配：</span>
                  {aiResult.grammar_note}
                </div>
              )}

              {aiResult.exam_tip && (
                <div
                  className="p-2 rounded-lg"
                  style={{
                    backgroundColor: 'var(--accent-emerald-soft)',
                    color: 'var(--accent-emerald)',
                  }}
                >
                  <span className="font-semibold">考研提示：</span>
                  {aiResult.exam_tip}
                </div>
              )}

              {aiResult.mode === 'antigravity_assist' && (
                <div className="space-y-2">
                  {aiResult.paragraph_zh_fallback && (
                    <div
                      className="p-2.5 rounded-xl leading-relaxed"
                      style={{
                        backgroundColor: 'var(--bg-muted)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      <div
                        className="text-[11px] font-semibold mb-1"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        本段精准译文参考：
                      </div>
                      {aiResult.paragraph_zh_fallback}
                    </div>
                  )}
                  {aiResult.antigravity_prompt && (
                    <button
                      onClick={() => handleCopyPrompt(aiResult.antigravity_prompt)}
                      className="w-full py-2 px-3 rounded-xl border text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer hover:opacity-85"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-strong)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      {copied ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                          已复制语境精解指令，可直接贴给 Antigravity
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          一键复制带语境精解 Prompt 问 Antigravity
                        </>
                      )}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
