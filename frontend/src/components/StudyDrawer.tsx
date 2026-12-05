import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpenCheck,
  Database,
  Feather,
  LocateFixed,
  Settings2,
  X,
} from 'lucide-react';
import type { ArticleDetail, SystemStatus } from '../types';

interface StudyDrawerProps {
  article: ArticleDetail | null;
  status: SystemStatus | null;
  open: boolean;
  onClose: () => void;
  onJumpToParagraph: (seq: number, word?: string) => void;
}

type DrawerTab = 'vocab' | 'expressions' | 'system';
type VocabSort = 'exam_freq' | 'polysemy' | 'order';
type ExprFilter = 'all' | 'writing_upgrade' | 'reading_collocation';

export function StudyDrawer({
  article,
  status,
  open,
  onClose,
  onJumpToParagraph,
}: StudyDrawerProps) {
  const [tab, setTab] = useState<DrawerTab>('vocab');
  const [vocabSort, setVocabSort] = useState<VocabSort>('polysemy');
  const [exprFilter, setExprFilter] = useState<ExprFilter>('all');

  const sortedVocab = useMemo(() => {
    if (!article) return [];
    const list = [...article.vocab_items];
    if (vocabSort === 'exam_freq') {
      list.sort((a, b) => b.real_exam_freq - a.real_exam_freq || b.article_count - a.article_count);
    } else if (vocabSort === 'polysemy') {
      list.sort(
        (a, b) =>
          Number(b.is_polysemy) - Number(a.is_polysemy) ||
          b.real_exam_freq - a.real_exam_freq ||
          b.article_count - a.article_count
      );
    } else {
      list.sort(
        (a, b) => (a.paragraph_seqs[0] ?? 999) - (b.paragraph_seqs[0] ?? 999)
      );
    }
    return list;
  }, [article, vocabSort]);

  const filteredExpressions = useMemo(() => {
    if (!article) return [];
    if (exprFilter === 'all') return article.expressions;
    return article.expressions.filter((e) => e.usage_type === exprFilter);
  }, [article, exprFilter]);

  if (!open) return null;

  const content = (
    <div
      className="h-full flex flex-col border-l"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      {/* Tabs Header */}
      <div
        className="px-3 pt-3 pb-2 border-b shrink-0 space-y-2"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1 text-xs font-medium">
            {(
              [
                {
                  id: 'vocab',
                  label: `考研词汇${article ? ` (${article.vocab_items.length})` : ''}`,
                  icon: BookOpenCheck,
                },
                {
                  id: 'expressions',
                  label: `地道表达${article ? ` (${article.expressions.length})` : ''}`,
                  icon: Feather,
                },
                { id: 'system', label: '引擎与词库', icon: Settings2 },
              ] as const
            ).map(({ id, label, icon: Icon }) => {
              const active = tab === id;
              return (
                <button
                  key={id}
                  onClick={() => setTab(id)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer"
                  style={{
                    backgroundColor: active ? 'var(--accent-primary-soft)' : 'transparent',
                    color: active ? 'var(--accent-primary)' : 'var(--text-secondary)',
                  }}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg hover:opacity-75 cursor-pointer"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Sub-filters */}
        {tab === 'vocab' && article && (
          <div className="flex items-center gap-1.5 text-[11px]">
            <span style={{ color: 'var(--text-muted)' }}>排序：</span>
            {(
              [
                { id: 'polysemy', label: '熟词僻义优先' },
                { id: 'exam_freq', label: '真题考频' },
                { id: 'order', label: '文中顺序' },
              ] as const
            ).map(({ id, label }) => (
              <button
                key={id}
                onClick={() => setVocabSort(id)}
                className="px-2 py-0.5 rounded-md cursor-pointer"
                style={{
                  backgroundColor: vocabSort === id ? 'var(--accent-primary)' : 'var(--bg-muted)',
                  color: vocabSort === id ? '#fff' : 'var(--text-secondary)',
                }}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        {tab === 'expressions' && article && (
          <div className="flex items-center gap-1.5 text-[11px]">
            {(
              [
                { id: 'all', label: '全部表达' },
                { id: 'writing_upgrade', label: '作文高分迁移' },
                { id: 'reading_collocation', label: '阅读高频搭配' },
              ] as const
            ).map(({ id, label }) => (
              <button
                key={id}
                onClick={() => setExprFilter(id)}
                className="px-2 py-0.5 rounded-md cursor-pointer"
                style={{
                  backgroundColor: exprFilter === id ? 'var(--accent-primary)' : 'var(--bg-muted)',
                  color: exprFilter === id ? '#fff' : 'var(--text-secondary)',
                }}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 scroll-pane safe-bottom p-3 space-y-2.5">
        {/* TAB 1: VOCAB */}
        {tab === 'vocab' && (
          <>
            {sortedVocab.map((v) => (
              <div
                key={v.lemma}
                onClick={() => onJumpToParagraph(v.paragraph_seqs[0] ?? 0, v.lemma)}
                className="p-3 rounded-xl border transition-all cursor-pointer hover:shadow-xs space-y-1.5"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: v.is_polysemy ? 'var(--accent-amber)' : 'var(--border-subtle)',
                }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-baseline gap-1.5 flex-wrap">
                    <span className="font-editorial font-bold text-[15px]">{v.lemma}</span>
                    {v.phonetic && (
                      <span className="text-[11px] font-mono" style={{ color: 'var(--text-muted)' }}>
                        /{v.phonetic}/
                      </span>
                    )}
                    {v.is_polysemy && (
                      <span
                        className="inline-flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded"
                        style={{
                          backgroundColor: 'var(--accent-amber-soft)',
                          color: 'var(--accent-amber)',
                        }}
                      >
                        <AlertTriangle className="w-2.5 h-2.5" />
                        熟词僻义
                      </span>
                    )}
                  </div>
                  <LocateFixed
                    className="w-3.5 h-3.5 shrink-0 mt-0.5"
                    style={{ color: 'var(--text-muted)' }}
                  />
                </div>

                {/* 3 Frequency Dimensions */}
                <div className="flex flex-wrap gap-1 text-[10px]">
                  {v.real_exam_freq > 0 && (
                    <span
                      className="px-1.5 py-0.5 rounded font-semibold"
                      style={{
                        backgroundColor: 'var(--accent-amber-soft)',
                        color: 'var(--accent-amber)',
                      }}
                    >
                      真题考频 {v.real_exam_freq}次
                    </span>
                  )}
                  <span
                    className="px-1.5 py-0.5 rounded"
                    style={{
                      backgroundColor: 'var(--accent-primary-soft)',
                      color: 'var(--accent-primary)',
                    }}
                  >
                    本篇 {v.article_count}次 · 第
                    {v.paragraph_seqs.map((s) => s + 1).join('/')}段
                  </span>
                  {v.corpus_freq_rank && (
                    <span
                      className="px-1.5 py-0.5 rounded"
                      style={{
                        backgroundColor: 'var(--bg-muted)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {v.corpus_freq_rank}
                    </span>
                  )}
                </div>

                <div className="text-xs font-medium leading-relaxed">
                  {v.context_meaning || v.dict_meaning}
                </div>
                {v.context_note && (
                  <div className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    {v.context_note}
                  </div>
                )}
              </div>
            ))}
            {sortedVocab.length === 0 && (
              <div className="text-center py-8 text-xs" style={{ color: 'var(--text-muted)' }}>
                暂无词汇数据
              </div>
            )}
          </>
        )}

        {/* TAB 2: EXPRESSIONS */}
        {tab === 'expressions' && (
          <>
            {filteredExpressions.map((ex, idx) => (
              <div
                key={`${ex.expression}-${idx}`}
                onClick={() => onJumpToParagraph(ex.paragraph_seq)}
                className="p-3 rounded-xl border cursor-pointer hover:shadow-xs space-y-1.5"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="text-[10px] font-semibold px-1.5 py-0.5 rounded"
                    style={{
                      backgroundColor:
                        ex.usage_type === 'writing_upgrade'
                          ? 'var(--accent-emerald-soft)'
                          : 'var(--accent-primary-soft)',
                      color:
                        ex.usage_type === 'writing_upgrade'
                          ? 'var(--accent-emerald)'
                          : 'var(--accent-primary)',
                    }}
                  >
                    {ex.usage_type === 'writing_upgrade' ? '作文高分迁移' : '阅读高频搭配'}
                  </span>
                  <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    第 {ex.paragraph_seq + 1} 段 →
                  </span>
                </div>

                <div className="font-editorial font-semibold text-sm leading-snug">
                  {ex.expression}
                </div>
                <div className="text-xs" style={{ color: 'var(--text-primary)' }}>
                  {ex.meaning_zh}
                </div>
                {ex.writing_tip && (
                  <div
                    className="text-[11px] p-2 rounded-lg leading-relaxed"
                    style={{
                      backgroundColor: 'var(--bg-muted)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <span className="font-semibold">用法与写作迁移：</span>
                    {ex.writing_tip}
                  </div>
                )}
              </div>
            ))}
            {filteredExpressions.length === 0 && (
              <div className="text-center py-8 text-xs" style={{ color: 'var(--text-muted)' }}>
                暂无符合条件的地道表达
              </div>
            )}
          </>
        )}

        {/* TAB 3: SYSTEM & DICTIONARY */}
        {tab === 'system' && status && (
          <div className="space-y-3 text-xs">
            <div
              className="p-3 rounded-xl border space-y-1.5"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div className="font-semibold flex items-center gap-1.5">
                <Settings2 className="w-3.5 h-3.5" style={{ color: 'var(--accent-primary)' }} />
                大模型引擎状态
              </div>
              <div style={{ color: 'var(--text-secondary)' }}>
                当前模式：<strong>{status.llm_provider}</strong> ({status.active_model})
              </div>
              <div style={{ color: 'var(--text-secondary)' }}>
                在线实时划词：{status.live_api_ready ? '已就绪' : '本地协作模式（免费 0 消耗）'}
              </div>
              <div style={{ color: 'var(--text-muted)' }} className="pt-1 leading-relaxed">
                在项目根目录 <code>.env</code> 修改 <code>LLM_PROVIDER=gemini</code> 或{' '}
                <code>deepseek</code> 并填入密钥，重启即可无缝切换云端全自动模式。
              </div>
            </div>

            <div
              className="p-3 rounded-xl border space-y-1.5"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div className="font-semibold flex items-center gap-1.5">
                <Database className="w-3.5 h-3.5" style={{ color: 'var(--accent-emerald)' }} />
                离线权威词典底座
              </div>
              <div style={{ color: 'var(--text-secondary)' }}>
                ECDICT 词条数：<strong>{status.dictionary.sqlite_ecdict.entries.toLocaleString()}</strong>
              </div>
              <div style={{ color: 'var(--text-secondary)' }}>
                词形还原索引：<strong>{status.dictionary.sqlite_ecdict.forms.toLocaleString()}</strong>
              </div>
              <div style={{ color: 'var(--text-secondary)' }}>
                考研大纲/真题词：<strong>{status.dictionary.sqlite_ecdict.kaoyan_entries.toLocaleString()}</strong>
              </div>
              <div
                className="pt-1.5 mt-1 border-t"
                style={{
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-muted)',
                }}
              >
                本地 MDX 扩展口：
                {status.dictionary.mdx_extension.available
                  ? `已挂载 ${status.dictionary.mdx_extension.detected_files.join(', ')}`
                  : '已就绪（后期可将合法牛津/朗文 .mdx 放入 data/dictionaries/）'}
              </div>
            </div>

            <div
              className="p-3 rounded-xl border space-y-1"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div className="font-semibold">外刊采集源 ({status.sources_count} 个开放源)</div>
              <div className="flex flex-wrap gap-1 pt-1">
                {status.sources.map((s) => (
                  <span
                    key={s.name}
                    className="text-[10px] px-1.5 py-0.5 rounded"
                    style={{
                      backgroundColor: 'var(--bg-muted)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {s.name}
                  </span>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Right Panel */}
      <aside className="hidden xl:block w-80 2xl:w-96 shrink-0 h-full">{content}</aside>

      {/* Tablet/Mobile Overlay Drawer */}
      <div className="fixed inset-0 z-40 xl:hidden flex justify-end">
        <div
          className="fixed inset-0 bg-black/40 backdrop-blur-[1px]"
          onClick={onClose}
        />
        <div className="relative w-96 max-w-[90vw] h-full z-50 shadow-2xl">{content}</div>
      </div>
    </>
  );
}
