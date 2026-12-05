import { sampleReader } from '../portable';
import {
  BookOpen,
  Calendar,
  HelpCircle,
  Menu,
  Moon,
  PanelRight,
  RefreshCw,
  ScrollText,
  Sparkles,
  Sun,
} from 'lucide-react';
import type { EditionSummary, ExamType, JobStatus, SystemStatus, ThemeMode } from '../types';

interface TopBarProps {
  editions: EditionSummary[];
  currentDate: string;
  onSelectDate: (date: string) => void;
  examType: ExamType;
  onChangeExamType: (t: ExamType) => void;
  theme: ThemeMode;
  onChangeTheme: (t: ThemeMode) => void;
  status: SystemStatus | null;
  jobStatus: JobStatus | null;
  isCloudMode: boolean;
  refreshing: boolean;
  onTriggerGenerate: () => void;
  onCloudRefresh: () => void;
  onOpenHelp: () => void;
  onToggleLeftDrawer: () => void;
  onToggleRightDrawer: () => void;
}

const THEME_ORDER: ThemeMode[] = ['paper', 'sepia', 'dark'];

export function TopBar({
  editions,
  currentDate,
  onSelectDate,
  examType,
  onChangeExamType,
  theme,
  onChangeTheme,
  status,
  jobStatus,
  isCloudMode,
  refreshing,
  onTriggerGenerate,
  onCloudRefresh,
  onOpenHelp,
  onToggleLeftDrawer,
  onToggleRightDrawer,
}: TopBarProps) {
  const providerLabel =
    status?.llm_provider === 'gemini'
      ? 'Gemini 免费层'
      : status?.llm_provider === 'deepseek'
      ? 'DeepSeek'
      : 'Antigravity 协作';

  const cycleTheme = () => {
    const idx = THEME_ORDER.indexOf(theme);
    onChangeTheme(THEME_ORDER[(idx + 1) % THEME_ORDER.length]);
  };

  const MobileThemeIcon = theme === 'dark' ? Moon : theme === 'sepia' ? ScrollText : Sun;
  const mobileThemeTitle =
    theme === 'dark' ? '当前：护眼深色（点此切换）' : theme === 'sepia' ? '当前：羊皮纸（点此切换）' : '当前：暖纸白（点此切换）';

  const renderDatePicker = (compact = false) =>
    editions.length > 0 ? (
      <div
        className={`flex items-center gap-1.5 rounded-lg border text-xs min-w-0 ${
          compact ? 'px-2 py-1 flex-1 max-w-[200px]' : 'px-2.5 py-1.5 shrink-0'
        }`}
        style={{
          backgroundColor: 'var(--bg-elevated)',
          borderColor: 'var(--border-subtle)',
          color: 'var(--text-secondary)',
        }}
      >
        <Calendar className="w-3.5 h-3.5 shrink-0" />
        <select
          value={currentDate}
          onChange={(e) => onSelectDate(e.target.value)}
          className="bg-transparent outline-none font-medium cursor-pointer w-full min-w-0 truncate"
          style={{ color: 'var(--text-primary)' }}
          aria-label="选择刊物日期"
        >
          {editions.map((ed) => (
            <option key={ed.edition_date} value={ed.edition_date}>
              {ed.edition_date} ({ed.article_count}篇)
            </option>
          ))}
        </select>
      </div>
    ) : null;

  const renderExamToggle = () => (
    <div
      className="flex items-center p-0.5 rounded-lg border text-xs font-medium shrink-0 whitespace-nowrap"
      style={{
        backgroundColor: 'var(--bg-muted)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      {([1, 2] as ExamType[]).map((t) => {
        const active = examType === t;
        return (
          <button
            key={t}
            onClick={() => onChangeExamType(t)}
            className="px-2.5 py-1 rounded-md transition-all cursor-pointer whitespace-nowrap"
            style={{
              backgroundColor: active ? 'var(--bg-elevated)' : 'transparent',
              color: active ? 'var(--accent-primary)' : 'var(--text-secondary)',
              boxShadow: active ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
            }}
          >
            {t === 1 ? '英语一' : '英语二'}
          </button>
        );
      })}
    </div>
  );

  return (
    <header
      className="shrink-0 border-b select-none z-20 no-drag-chrome safe-top"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      {/* Row 1: Primary Bar (Single row on >= md, compact top row on mobile < md) */}
      <div className="h-12 md:h-14 flex items-center justify-between px-3 lg:px-5 gap-2">
        {/* Left: Menu + Brand + (Desktop/iPad Date Picker) */}
        <div className="flex items-center gap-2 min-w-0">
          <button
            onClick={onToggleLeftDrawer}
            className="p-2 rounded-lg hover:opacity-80 lg:hidden shrink-0 cursor-pointer"
            style={{ backgroundColor: 'var(--bg-muted)', color: 'var(--text-primary)' }}
            title="文章列表"
            aria-label="打开文章列表"
          >
            <Menu className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-2 shrink-0">
            <div
              className="w-7 h-7 md:w-8 md:h-8 rounded-lg flex items-center justify-center shadow-xs shrink-0"
              style={{ backgroundColor: 'var(--accent-primary)', color: '#fff' }}
            >
              <BookOpen className="w-4 h-4" />
            </div>
            <div className="leading-tight flex items-center gap-1.5">
              <span className="font-semibold text-sm tracking-tight whitespace-nowrap">
                KaoyanRead
              </span>
              <span
                className="hidden sm:inline-block text-[10px] font-medium px-1.5 py-0.5 rounded-full whitespace-nowrap"
                style={{
                  backgroundColor: 'var(--accent-primary-soft)',
                  color: 'var(--accent-primary)',
                }}
              >
                {sampleReader ? '单篇样刊体验版' : 'AI 精读'}
              </span>
            </div>
          </div>

          {/* Desktop/iPad Date Picker (moves to Row 2 on narrow phones to prevent overlap) */}
          <div className="hidden md:flex items-center">{renderDatePicker(false)}</div>
        </div>

        {/* Center: Desktop/iPad Exam I / Exam II Toggle */}
        <div className="hidden md:flex items-center">{renderExamToggle()}</div>

        {/* Right: Actions (all shrink-0 & whitespace-nowrap so zero vertical text wrap!) */}
        <div className="flex items-center gap-1.5 shrink-0">
          <span
            className="hidden xl:inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-full border whitespace-nowrap shrink-0"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
            title={`当前引擎：${status?.active_model || providerLabel}`}
          >
            <Sparkles className="w-3 h-3 shrink-0" style={{ color: 'var(--accent-amber)' }} />
            {providerLabel}
          </span>

          {/* Cloud Refresh / Local Fetch */}
          {isCloudMode ? (
            <button
              onClick={onCloudRefresh}
              disabled={refreshing}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-opacity hover:opacity-90 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
              style={{
                backgroundColor: 'var(--accent-primary)',
                borderColor: 'var(--accent-primary)',
                color: '#fff',
              }}
              title="刷新最新刊物并检查应用新版本"
            >
              <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${refreshing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">{refreshing ? '更新中' : '刷新'}</span>
            </button>
          ) : (
            <button
              onClick={onTriggerGenerate}
              disabled={jobStatus?.running}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-opacity hover:opacity-90 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
              style={{
                backgroundColor: 'var(--accent-primary)',
                borderColor: 'var(--accent-primary)',
                color: '#fff',
              }}
              title="抓取最新外刊候选并触发今日刊流程"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 shrink-0 ${jobStatus?.running ? 'animate-spin' : ''}`}
              />
              <span className="hidden md:inline">
                {jobStatus?.running ? '抓取中...' : '抓取新刊'}
              </span>
            </button>
          )}

          {/* Mobile Single-Button Theme Cycler (gives phone users easy access to Paper/Sepia/Dark!) */}
          <button
            onClick={cycleTheme}
            title={mobileThemeTitle}
            aria-label="切换护眼主题"
            className="md:hidden p-2 rounded-lg border cursor-pointer shrink-0"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--accent-primary)',
            }}
          >
            <MobileThemeIcon className="w-3.5 h-3.5" />
          </button>

          {/* Desktop / iPad 3-Theme Segmented Switcher */}
          <div
            className="hidden md:flex items-center p-0.5 rounded-lg border shrink-0"
            style={{
              backgroundColor: 'var(--bg-muted)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            {(
              [
                { id: 'paper', icon: Sun, title: '暖纸白' },
                { id: 'sepia', icon: ScrollText, title: '羊皮纸' },
                { id: 'dark', icon: Moon, title: '护眼深色' },
              ] as const
            ).map(({ id, icon: Icon, title }) => (
              <button
                key={id}
                onClick={() => onChangeTheme(id)}
                title={title}
                className="p-1.5 rounded-md cursor-pointer transition-colors"
                style={{
                  backgroundColor: theme === id ? 'var(--bg-elevated)' : 'transparent',
                  color: theme === id ? 'var(--accent-primary)' : 'var(--text-muted)',
                }}
              >
                <Icon className="w-3.5 h-3.5" />
              </button>
            ))}
          </div>

          {/* Help / Usage Guide Button */}
          <button
            onClick={onOpenHelp}
            className="inline-flex items-center gap-1 p-2 md:px-2.5 md:py-1.5 rounded-lg border hover:opacity-85 cursor-pointer text-xs font-medium whitespace-nowrap shrink-0"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
            title="网站功能介绍与使用指南"
            aria-label="打开使用指南"
          >
            <HelpCircle className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-primary)' }} />
            <span className="hidden lg:inline">指南</span>
          </button>

          {/* Right Study Drawer Toggle */}
          <button
            onClick={onToggleRightDrawer}
            className="p-2 rounded-lg border hover:opacity-85 cursor-pointer shrink-0"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
            title="词汇与地道表达面板"
            aria-label="打开词汇与表达面板"
          >
            <PanelRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Row 2 (Mobile < md ONLY): Clean, non-overlapping Date Picker + Exam I / II Toggle */}
      <div
        className="md:hidden px-3 py-1.5 border-t flex items-center justify-between gap-2"
        style={{
          backgroundColor: 'var(--bg-app)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        {renderDatePicker(true)}
        {renderExamToggle()}
      </div>
    </header>
  );
}
