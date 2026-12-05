import { useMemo, useState } from 'react';
import { CheckCircle2, Clock, Flame, Star, X } from 'lucide-react';
import type { ArticleSummary, ExamType } from '../types';

interface ArticleSidebarProps {
  articles: ArticleSummary[];
  selectedId: number | null;
  examType: ExamType;
  onSelectArticle: (id: number) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const CATEGORIES = ['全部', '科技', '经济', '社会文化', '教育医疗'];

export function ArticleSidebar({
  articles,
  selectedId,
  examType,
  onSelectArticle,
  mobileOpen,
  onCloseMobile,
}: ArticleSidebarProps) {
  const [category, setCategory] = useState('全部');

  const readCount = useMemo(() => articles.filter((a) => a.is_read).length, [articles]);

  const { intensiveList, extensiveList } = useMemo(() => {
    const filtered =
      category === '全部' ? articles : articles.filter((a) => a.category === category);
    return {
      intensiveList: filtered.filter((a) => a.tier === 'intensive'),
      extensiveList: filtered.filter((a) => a.tier !== 'intensive'),
    };
  }, [articles, category]);

  const renderCard = (art: ArticleSummary) => {
    const active = art.id === selectedId;
    const fitScore = examType === 1 ? art.fit_exam1 : art.fit_exam2;

    return (
      <button
        key={art.id}
        onClick={() => {
          onSelectArticle(art.id);
          onCloseMobile();
        }}
        className="w-full text-left p-3 rounded-xl border transition-all cursor-pointer group"
        style={{
          backgroundColor: active ? 'var(--bg-elevated)' : 'transparent',
          borderColor: active ? 'var(--accent-primary)' : 'var(--border-subtle)',
          boxShadow: active ? '0 2px 8px rgba(0,0,0,0.05)' : 'none',
        }}
      >
        <div className="flex items-center justify-between gap-1.5 mb-1.5">
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className="text-[10px] font-semibold px-1.5 py-0.5 rounded shrink-0"
              style={{
                backgroundColor:
                  art.tier === 'intensive'
                    ? 'var(--accent-amber-soft)'
                    : 'var(--accent-primary-soft)',
                color:
                  art.tier === 'intensive'
                    ? 'var(--accent-amber)'
                    : 'var(--accent-primary)',
              }}
            >
              {art.tier === 'intensive' ? '核心精读' : art.category}
            </span>
            <span className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
              {art.source_name}
            </span>
          </div>
          {art.is_read && (
            <CheckCircle2
              className="w-3.5 h-3.5 shrink-0"
              style={{ color: 'var(--accent-emerald)' }}
            />
          )}
        </div>

        <h3
          className="font-editorial text-[13.5px] font-semibold leading-snug line-clamp-2 mb-1"
          style={{ color: 'var(--text-primary)' }}
        >
          {art.title}
        </h3>
        {art.title_zh && art.title_zh !== art.title && (
          <p
            className="text-xs line-clamp-1 mb-2"
            style={{ color: 'var(--text-secondary)' }}
          >
            {art.title_zh}
          </p>
        )}

        <div
          className="flex items-center justify-between text-[11px]"
          style={{ color: 'var(--text-muted)' }}
        >
          <span className="inline-flex items-center gap-2">
            <span>{art.word_count}词</span>
            <span className="inline-flex items-center gap-0.5">
              <Clock className="w-3 h-3" />
              {art.read_minutes}m
            </span>
          </span>
          <span
            className="inline-flex items-center gap-0.5 font-medium"
            style={{ color: 'var(--accent-amber)' }}
            title={`对考研英语${examType === 1 ? '一' : '二'}适配度 ${fitScore}/5`}
          >
            <Star className="w-3 h-3 fill-current" />
            {fitScore}.0
          </span>
        </div>
      </button>
    );
  };

  const sidebarContent = (
    <div
      className="h-full flex flex-col border-r"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      {/* Progress & Filter Header */}
      <div
        className="p-3.5 border-b space-y-2.5 shrink-0"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex items-center justify-between">
          <div className="text-xs font-semibold flex items-center gap-1.5">
            <span>今日精选</span>
            <span
              className="px-1.5 py-0.5 rounded-full text-[11px]"
              style={{
                backgroundColor: 'var(--bg-muted)',
                color: 'var(--text-secondary)',
              }}
            >
              已读 {readCount}/{articles.length}
            </span>
          </div>
          <button
            onClick={onCloseMobile}
            className="p-1 rounded-md lg:hidden"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-wrap gap-1">
          {CATEGORIES.map((cat) => {
            const active = category === cat;
            return (
              <button
                key={cat}
                onClick={() => setCategory(cat)}
                className="text-[11px] px-2 py-1 rounded-md transition-colors cursor-pointer"
                style={{
                  backgroundColor: active ? 'var(--accent-primary)' : 'var(--bg-muted)',
                  color: active ? '#fff' : 'var(--text-secondary)',
                }}
              >
                {cat}
              </button>
            );
          })}
        </div>
      </div>

      {/* Scrollable Article List */}
      <div className="flex-1 scroll-pane safe-bottom p-3 space-y-4">
        {intensiveList.length > 0 && (
          <section className="space-y-2">
            <div
              className="text-[11px] font-semibold uppercase tracking-wider flex items-center gap-1 px-1"
              style={{ color: 'var(--accent-amber)' }}
            >
              <Flame className="w-3.5 h-3.5" />
              今日必读精读 ({intensiveList.length})
            </div>
            <div className="space-y-2">{intensiveList.map(renderCard)}</div>
          </section>
        )}

        {extensiveList.length > 0 && (
          <section className="space-y-2">
            <div
              className="text-[11px] font-semibold uppercase tracking-wider px-1"
              style={{ color: 'var(--text-muted)' }}
            >
              拓展泛读 · 英语{examType === 1 ? '一' : '二'}优先 ({extensiveList.length})
            </div>
            <div className="space-y-2">{extensiveList.map(renderCard)}</div>
          </section>
        )}

        {articles.length === 0 && (
          <div className="text-center py-10 text-xs" style={{ color: 'var(--text-muted)' }}>
            暂无已发布刊物
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Left Column */}
      <aside className="hidden lg:block w-72 xl:w-80 shrink-0 h-full">
        {sidebarContent}
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-[1px]"
            onClick={onCloseMobile}
          />
          <div className="relative w-80 max-w-[85vw] h-full z-50 shadow-2xl">
            {sidebarContent}
          </div>
        </div>
      )}
    </>
  );
}
