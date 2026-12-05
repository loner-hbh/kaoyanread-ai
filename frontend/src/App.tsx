import { sampleReader } from './portable';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, getSavedPasscode, setSavedPasscode } from './api/client';
import { ArticleSidebar } from './components/ArticleSidebar';
import { HelpGuideModal } from './components/HelpGuideModal';
import { ReaderPane } from './components/ReaderPane';
import { SelectionPopover, type ActiveSelection } from './components/SelectionPopover';
import { StudyDrawer } from './components/StudyDrawer';
import { TopBar } from './components/TopBar';
import type {
  AILookupResult,
  ArticleDetail,
  EditionDetail,
  EditionSummary,
  ExamType,
  JobStatus,
  LocalLookupResult,
  SystemStatus,
  ThemeMode,
  TranslationMode,
} from './types';

export function App() {
  const [examType, setExamType] = useState<ExamType>(() =>
    localStorage.getItem('kaoyanread_exam') === '2' ? 2 : 1
  );
  const [theme, setTheme] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem('kaoyanread_theme');
    return saved === 'sepia' || saved === 'dark' ? saved : 'paper';
  });
  const [translationMode, setTranslationMode] = useState<TranslationMode>('english_only');
  const [highlightVocab, setHighlightVocab] = useState(true);

  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [editions, setEditions] = useState<EditionSummary[]>([]);
  const [currentEdition, setCurrentEdition] = useState<EditionDetail | null>(null);
  const [selectedArticleId, setSelectedArticleId] = useState<number | null>(null);
  const [articleDetail, setArticleDetail] = useState<ArticleDetail | null>(null);
  const [articleLoading, setArticleLoading] = useState(false);

  const [leftMobileOpen, setLeftMobileOpen] = useState(false);
  const [rightDrawerOpen, setRightDrawerOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1280 : true
  );
  const [helpOpen, setHelpOpen] = useState(false);
  const [jumpTarget, setJumpTarget] = useState<{
    seq: number;
    word?: string;
    nonce: number;
  } | null>(null);

  // Selection & lookup states
  const [selection, setSelection] = useState<ActiveSelection | null>(null);
  const [localResult, setLocalResult] = useState<LocalLookupResult | null>(null);
  const [localLoading, setLocalLoading] = useState(false);
  const [aiResult, setAiResult] = useState<AILookupResult | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  // Job & notice state
  const [jobStatus, setJobStatus] = useState<JobStatus | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [authRequired, setAuthRequired] = useState(false);
  const [passcodeInput, setPasscodeInput] = useState(getSavedPasscode());

  // Cloud PWA refresh & auto-update state
  const [isCloudMode, setIsCloudMode] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [newEditionDate, setNewEditionDate] = useState<string | null>(null);
  const lastBgCheckRef = useRef<number>(Date.now());

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('kaoyanread_theme', theme);
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (meta) {
      meta.content =
        theme === 'dark' ? '#181b20' : theme === 'sepia' ? '#f7efdf' : '#fdfcf9';
    }
  }, [theme]);

  useEffect(() => {
    localStorage.setItem('kaoyanread_exam', String(examType));
  }, [examType]);

  const loadEdition = useCallback(
    async (date: string | null, exam: ExamType, bustCache = false) => {
      try {
        const [runtimeMode, st, eds, edDetail] = await Promise.all([
          api.getRuntimeMode(),
          api.getStatus(),
          api.listEditions(bustCache),
          date
            ? api.getEditionByDate(date, exam, bustCache)
            : api.getLatestEdition(exam, bustCache),
        ]);
        setIsCloudMode(runtimeMode === 'cloud_static');
        setAuthRequired(false);
        setStatus(st);
        setEditions(eds);
        setCurrentEdition(edDetail);

        if (edDetail && edDetail.articles.length > 0) {
          setSelectedArticleId((prev) =>
            prev && edDetail.articles.some((a) => a.id === prev)
              ? prev
              : edDetail.articles[0].id
          );
        } else {
          setSelectedArticleId(null);
          setArticleDetail(null);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('口令') || msg.includes('401')) {
          setAuthRequired(true);
        } else {
          setBanner(`连接后端失败：${msg}`);
        }
      }
    },
    []
  );

  useEffect(() => {
    loadEdition(currentEdition?.edition_date ?? null, examType);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [examType]);

  useEffect(() => {
    if (selectedArticleId == null) return;
    let cancelled = false;
    setArticleLoading(true);
    setSelection(null);
    api
      .getArticle(selectedArticleId)
      .then((detail) => {
        if (!cancelled) setArticleDetail(detail);
      })
      .catch((err) => {
        if (!cancelled) setBanner(`加载文章失败：${err.message}`);
      })
      .finally(() => {
        if (!cancelled) setArticleLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedArticleId]);

  // Poll job status while running
  useEffect(() => {
    if (!jobStatus?.running) return;
    const timer = setInterval(async () => {
      try {
        const js = await api.getJobStatus();
        setJobStatus(js);
        if (!js.running) {
          setBanner(js.error ? `采选异常：${js.error}` : js.message);
          loadEdition(null, examType);
        }
      } catch {
        // ignore transient poll error
      }
    }, 2000);
    return () => clearInterval(timer);
  }, [jobStatus?.running, examType, loadEdition]);

  const handleSelectText = useCallback(
    async (sel: ActiveSelection) => {
      setSelection(sel);
      setLocalResult(null);
      setAiResult(null);
      setAiError(null);

      if (sel.isSingleWord) {
        setLocalLoading(true);
        try {
          const res = await api.lookupLocal({
            text: sel.text,
            article_id: articleDetail?.id,
            paragraph_seq: sel.paragraphSeq,
          });
          setLocalResult(res);
        } catch {
          setLocalResult(null);
        } finally {
          setLocalLoading(false);
        }
      } else if (!sampleReader) {
        // Automatically trigger contextual AI lookup for multi-word phrases / sentences
        setAiLoading(true);
        try {
          const res = await api.lookupAI({
            text: sel.text,
            paragraph_text: sel.paragraphText,
            article_id: articleDetail?.id,
            paragraph_seq: sel.paragraphSeq,
            exam_type: examType,
          });
          setAiResult(res);
        } catch (err) {
          setAiError(err instanceof Error ? err.message : String(err));
        } finally {
          setAiLoading(false);
        }
      }
    },
    [articleDetail?.id, examType]
  );

  const handleRequestAI = async () => {
    if (!selection) return;
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await api.lookupAI({
        text: selection.text,
        context_sentence: selection.contextSentence,
        paragraph_text: selection.paragraphText,
        article_id: articleDetail?.id,
        paragraph_seq: selection.paragraphSeq,
        exam_type: examType,
      });
      setAiResult(res);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : String(err));
    } finally {
      setAiLoading(false);
    }
  };

  const handleRequestSentenceAI = async () => {
    if (!selection?.contextSentence) return;
    const sentence = selection.contextSentence;
    const nextSel: ActiveSelection = {
      ...selection,
      text: sentence,
      isSingleWord: false,
    };
    setSelection(nextSel);
    setLocalResult(null);
    setAiResult(null);
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await api.lookupAI({
        text: sentence,
        context_sentence: sentence,
        paragraph_text: selection.paragraphText,
        article_id: articleDetail?.id,
        paragraph_seq: selection.paragraphSeq,
        exam_type: examType,
      });
      setAiResult(res);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : String(err));
    } finally {
      setAiLoading(false);
    }
  };

  const handleToggleRead = async () => {
    if (!articleDetail) return;
    const nextRead = !articleDetail.is_read;
    try {
      await api.setArticleRead(articleDetail.id, nextRead);
      setArticleDetail({ ...articleDetail, is_read: nextRead });
      setCurrentEdition((prev) =>
        prev
          ? {
              ...prev,
              articles: prev.articles.map((a) =>
                a.id === articleDetail.id ? { ...a, is_read: nextRead } : a
              ),
            }
          : prev
      );
    } catch (err) {
      setBanner(`更新阅读状态失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  // Auto-check for new editions & frontend updates when returning from iPad background
  useEffect(() => {
    if (!isCloudMode) return;
    const onVisible = async () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastBgCheckRef.current < 5 * 60 * 1000) return;
      lastBgCheckRef.current = now;

      const [hasUpdate, latestList] = await Promise.all([
        api.checkAppUpdate(),
        api.listEditions(true).catch(() => []),
      ]);
      if (hasUpdate) {
        setUpdateAvailable(true);
      }
      if (
        latestList.length > 0 &&
        currentEdition?.edition_date &&
        latestList[0].edition_date > currentEdition.edition_date
      ) {
        setNewEditionDate(latestList[0].edition_date);
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [isCloudMode, currentEdition?.edition_date]);

  const handleCloudRefresh = async () => {
    setRefreshing(true);
    setBanner(null);
    try {
      const hasUpdate = await api.checkAppUpdate();
      if (hasUpdate) {
        window.location.reload();
        return;
      }
      api.clearStaticCache();
      const latestList = await api.listEditions(true);
      const latestDate = latestList[0]?.edition_date ?? null;
      await loadEdition(latestDate, examType, true);
      setNewEditionDate(null);
      setUpdateAvailable(false);
      setBanner(
        latestDate
          ? `已同步至最新刊物（${latestDate}），当前界面已是最新版本`
          : '刷新完成，当前已是最新版本'
      );
      setTimeout(() => setBanner((prev) => (prev?.startsWith('已同步') || prev?.startsWith('刷新完成') ? null : prev)), 3000);
    } catch (err) {
      setBanner(`刷新失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setRefreshing(false);
    }
  };

  const handleTriggerGenerate = async () => {
    try {
      const res = await api.triggerGenerate();
      if (res.accepted) {
        setJobStatus({
          running: true,
          edition_date: res.edition_date ?? null,
          message: '正在抓取外刊候选池...',
          last_result: null,
          error: null,
          updated_at: new Date().toISOString(),
        });
        setBanner('已触发外刊采集与精编流程，请稍候...');
      } else {
        setBanner(res.detail || '任务正在运行中');
      }
    } catch (err) {
      setBanner(`触发失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  if (authRequired) {
    return (
      <div className="h-full flex items-center justify-center p-6">
        <div
          className="w-full max-w-sm p-6 rounded-2xl border space-y-4 shadow-lg"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <h1 className="text-base font-bold">KaoyanRead AI · 个人访问口令</h1>
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            该服务已开启单用户口令保护，请输入 <code>.env</code> 中配置的 ACCESS_PASSCODE：
          </p>
          <input
            type="password"
            value={passcodeInput}
            onChange={(e) => setPasscodeInput(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border text-sm outline-none"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
            }}
            placeholder="输入访问口令"
          />
          <button
            onClick={() => {
              setSavedPasscode(passcodeInput);
              loadEdition(null, examType);
            }}
            className="w-full py-2 rounded-lg text-sm font-medium text-white cursor-pointer"
            style={{ backgroundColor: 'var(--accent-primary)' }}
          >
            解锁进入工作台
          </button>
        </div>
      </div>
    );
  }

  const handleRootClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!selection) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest?.('[data-selection-popover="true"]')) return;
    // Do not dismiss if user just completed a native text selection
    const nativeSel = window.getSelection();
    if (nativeSel && !nativeSel.isCollapsed && nativeSel.toString().trim().length >= 2) {
      return;
    }
    setSelection(null);
  };

  return (
    <div
      className="h-full flex flex-col overflow-hidden"
      onClick={handleRootClick}
    >
      <TopBar
        editions={editions}
        currentDate={currentEdition?.edition_date ?? ''}
        onSelectDate={(d) => loadEdition(d, examType)}
        examType={examType}
        onChangeExamType={setExamType}
        theme={theme}
        onChangeTheme={setTheme}
        status={status}
        jobStatus={jobStatus}
        isCloudMode={isCloudMode}
        refreshing={refreshing}
        onTriggerGenerate={handleTriggerGenerate}
        onCloudRefresh={handleCloudRefresh}
        onOpenHelp={() => setHelpOpen(true)}
        onToggleLeftDrawer={() => setLeftMobileOpen((v) => !v)}
        onToggleRightDrawer={() => setRightDrawerOpen((v) => !v)}
      />

      {updateAvailable && (
        <div
          className="px-4 py-2 text-xs flex items-center justify-between border-b shrink-0"
          style={{
            backgroundColor: 'var(--accent-primary-soft)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--accent-primary)',
          }}
        >
          <span>✨ 检测到界面新版本已发布，点击即可无缝更新（无需清后台）</span>
          <button
            onClick={() => window.location.reload()}
            className="px-2.5 py-1 rounded-md text-white font-semibold ml-3 shrink-0 cursor-pointer"
            style={{ backgroundColor: 'var(--accent-primary)' }}
          >
            一键更新
          </button>
        </div>
      )}

      {newEditionDate && (
        <div
          className="px-4 py-2 text-xs flex items-center justify-between border-b shrink-0"
          style={{
            backgroundColor: 'var(--accent-emerald-soft)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--accent-emerald)',
          }}
        >
          <span>🎉 今日新刊（{newEditionDate}）已自动送达！</span>
          <button
            onClick={() => {
              const target = newEditionDate;
              setNewEditionDate(null);
              api.clearStaticCache();
              loadEdition(target, examType, true);
            }}
            className="px-2.5 py-1 rounded-md text-white font-semibold ml-3 shrink-0 cursor-pointer"
            style={{ backgroundColor: 'var(--accent-emerald)' }}
          >
            立即阅读
          </button>
        </div>
      )}

      {banner && (
        <div
          className="px-4 py-2 text-xs flex items-center justify-between border-b shrink-0"
          style={{
            backgroundColor: 'var(--accent-amber-soft)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--accent-amber)',
          }}
        >
          <span>{jobStatus?.running ? jobStatus.message : banner}</span>
          <button
            onClick={() => setBanner(null)}
            className="underline ml-3 shrink-0 cursor-pointer"
          >
            关闭
          </button>
        </div>
      )}

      <div className="flex-1 min-h-0 flex overflow-hidden">
        <ArticleSidebar
          articles={currentEdition?.articles ?? []}
          selectedId={selectedArticleId}
          examType={examType}
          onSelectArticle={setSelectedArticleId}
          mobileOpen={leftMobileOpen}
          onCloseMobile={() => setLeftMobileOpen(false)}
        />

        <ReaderPane
          article={articleDetail}
          loading={articleLoading}
          examType={examType}
          translationMode={translationMode}
          onChangeTranslationMode={setTranslationMode}
          highlightVocab={highlightVocab}
          onToggleHighlightVocab={() => setHighlightVocab((v) => !v)}
          onToggleRead={handleToggleRead}
          onSelectText={handleSelectText}
          jumpTarget={jumpTarget}
        />

        <StudyDrawer
          article={articleDetail}
          status={status}
          open={rightDrawerOpen}
          onClose={() => setRightDrawerOpen(false)}
          onJumpToParagraph={(seq, word) =>
            setJumpTarget({ seq, word, nonce: Date.now() })
          }
        />
      </div>

      <SelectionPopover
        selection={selection}
        paragraphTranslation={articleDetail?.paragraphs.find(p => p.seq_no === selection?.paragraphSeq)?.zh_text}
        localResult={localResult}
        localLoading={localLoading}
        aiResult={aiResult}
        aiLoading={aiLoading}
        aiError={aiError}
        onRequestAI={handleRequestAI}
        onRequestSentenceAI={handleRequestSentenceAI}
        onClose={() => setSelection(null)}
      />

      <HelpGuideModal
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        isCloudMode={isCloudMode}
      />
    </div>
  );
}

export default App;
