import { SampleVersions } from './SampleVersions';
import { sampleReader } from '../portable';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ALargeSmall,
  CheckCircle2,
  Columns2,
  ExternalLink,
  Eye,
  FileText,
  Highlighter,
  Languages,
  Layers,
  Link2,
  ListTree,
  Pause,
  PenLine,
  RotateCcw,
  Sparkles,
  TextSelect,
  Unlink2,
  Volume2,
  X,
} from 'lucide-react';
import type { ArticleDetail, ExamType, ParagraphItem, TranslationMode, VocabItem } from '../types';
import { ttsEngine, type TTSParagraph, type TTSState } from '../utils/tts';
import {
  alignFullTranslationRows,
  classifyParagraphBlock,
  isChineseSubheading,
  shouldRenderChineseAsHeading,
  type ParsedBlock,
} from '../utils/typography';
import { AudioPlayerBar } from './AudioPlayerBar';
import type { ActiveSelection } from './SelectionPopover';
import { SummaryCheckCard } from './SummaryCheckCard';

type FontScale = 'sm' | 'md' | 'lg';
const FONT_SCALE_STORAGE_KEY = 'kaoyanread_font_scale';

function loadSavedFontScale(): FontScale {
  try {
    const v = localStorage.getItem(FONT_SCALE_STORAGE_KEY);
    if (v === 'sm' || v === 'md' || v === 'lg') return v;
  } catch {
    // ignore
  }
  return 'md';
}

interface EnrichedBlock {
  para: ParagraphItem;
  block: ParsedBlock;
  bodyNum: number | null; // Sequential 1, 2, 3... for body & blockquote only
}

interface ReaderPaneProps {
  article: ArticleDetail | null;
  loading: boolean;
  examType: ExamType;
  translationMode: TranslationMode;
  onChangeTranslationMode: (mode: TranslationMode) => void;
  highlightVocab: boolean;
  onToggleHighlightVocab: () => void;
  onToggleRead: () => void;
  onSelectText: (sel: ActiveSelection) => void;
  jumpTarget: { seq: number; word?: string; nonce: number } | null;
}

interface TokenPiece {
  text: string;
  isWord: boolean;
  start: number;
  end: number;
  wordIdx: number; // -1 for whitespace/punctuation
}

const TOKEN_RE = /[A-Za-z][A-Za-z'-]*/g;

function tokenizeParagraph(text: string): TokenPiece[] {
  const pieces: TokenPiece[] = [];
  let last = 0;
  let wordIdx = 0;
  TOKEN_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = TOKEN_RE.exec(text)) !== null) {
    if (m.index > last) {
      pieces.push({
        text: text.slice(last, m.index),
        isWord: false,
        start: last,
        end: m.index,
        wordIdx: -1,
      });
    }
    pieces.push({
      text: m[0],
      isWord: true,
      start: m.index,
      end: m.index + m[0].length,
      wordIdx: wordIdx++,
    });
    last = m.index + m[0].length;
  }
  if (last < text.length) {
    pieces.push({
      text: text.slice(last),
      isWord: false,
      start: last,
      end: text.length,
      wordIdx: -1,
    });
  }
  return pieces;
}

/** Extract the complete English sentence containing character index `offset`. */
function extractContainingSentence(paragraph: string, offset: number): string {
  const isSentenceEnd = (idx: number): boolean => {
    const ch = paragraph[idx];
    if (ch !== '.' && ch !== '?' && ch !== '!') return false;
    const next = paragraph[idx + 1];
    if (next && !/\s|["'”’)\]]/.test(next)) return false;
    if (ch === '.') {
      const before = paragraph.slice(Math.max(0, idx - 5), idx + 1);
      if (/\b(?:Dr|Mr|Ms|Mrs|Prof|St|vs|No|Fig|Jan|Feb|Nov|Dec|U\.S|U\.K|e\.g|i\.e)\.$/i.test(before)) {
        return false;
      }
    }
    return true;
  };

  let start = 0;
  for (let i = Math.min(offset, paragraph.length - 1) - 1; i >= 0; i--) {
    if (isSentenceEnd(i)) {
      start = i + 1;
      break;
    }
  }
  let end = paragraph.length;
  for (let i = Math.max(0, offset); i < paragraph.length; i++) {
    if (isSentenceEnd(i)) {
      end = i + 1;
      if (paragraph[end] && /["'”’)\]]/.test(paragraph[end])) {
        end += 1;
      }
      break;
    }
  }
  return paragraph.slice(start, end).trim();
}

/**
 * Smart word-boundary snapping for native drag selections:
 * - Drops accidental 1-char stray trailing letter of a longer word (e.g. "communication a" -> "communication")
 * - Expands intentional mid-word drags to full word boundaries cleanly
 */
function snapRangeToWordBounds(range: Range, paragraphText: string): { text: string; startOffset: number } | null {
  const getTokenEl = (node: Node): HTMLElement | null => {
    const el = node.nodeType === Node.ELEMENT_NODE ? (node as HTMLElement) : node.parentElement;
    return el?.closest?.('[data-tok-start]') as HTMLElement | null;
  };

  const startEl = getTokenEl(range.startContainer);
  const endEl = getTokenEl(range.endContainer);
  if (!startEl || !endEl) {
    const fallback = range.toString().trim();
    return fallback ? { text: fallback, startOffset: Math.max(0, paragraphText.indexOf(fallback)) } : null;
  }

  let s = Number(startEl.dataset.tokStart) + range.startOffset;
  let e = Number(endEl.dataset.tokStart) + range.endOffset;
  if (e < s) [s, e] = [e, s];

  const isWordChar = (ch: string | undefined) => Boolean(ch && /[A-Za-z0-9'-]/.test(ch));

  // Snap start boundary
  if (s > 0 && isWordChar(paragraphText[s - 1]) && isWordChar(paragraphText[s])) {
    // Find word containing s
    let ws = s;
    while (ws > 0 && isWordChar(paragraphText[ws - 1])) ws--;
    let we = s;
    while (we < paragraphText.length && isWordChar(paragraphText[we])) we++;
    // If only the very last 1 char of a multi-char word was accidentally grazed, skip forward
    if (we - s === 1 && we - ws >= 3 && we < e) {
      s = we;
    } else {
      s = ws;
    }
  }

  // Snap end boundary
  if (e > 0 && e < paragraphText.length && isWordChar(paragraphText[e - 1]) && isWordChar(paragraphText[e])) {
    let ws = e - 1;
    while (ws > 0 && isWordChar(paragraphText[ws - 1])) ws--;
    let we = e;
    while (we < paragraphText.length && isWordChar(paragraphText[we])) we++;
    // If user accidentally grazed just 1 leading char of the next multi-char word (e.g. "communication a" from "and")
    if (e - ws === 1 && we - ws >= 2 && ws > s) {
      e = ws;
    } else {
      e = we;
    }
  }

  const cleaned = paragraphText
    .slice(s, e)
    .replace(/^[\s,;:"'“”‘’(\[]+|[\s,;:"'“”‘’)\]]+$/g, '')
    .trim();

  if (!cleaned || !/[A-Za-z]/.test(cleaned)) return null;
  return { text: cleaned, startOffset: s };
}

export function ReaderPane({
  article,
  loading,
  examType,
  translationMode,
  onChangeTranslationMode,
  highlightVocab,
  onToggleHighlightVocab,
  onToggleRead,
  onSelectText,
  jumpTarget,
}: ReaderPaneProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const enPaneRef = useRef<HTMLDivElement | null>(null);
  const zhPaneRef = useRef<HTMLDivElement | null>(null);
  const syncLockRef = useRef<'en' | 'zh' | null>(null);
  const syncTimerRef = useRef<number | null>(null);

  const [peekSeqs, setPeekSeqs] = useState<Record<number, boolean>>({});
  const [flashedSeq, setFlashedSeq] = useState<number | null>(null);
  const [fontScale, setFontScale] = useState<FontScale>(loadSavedFontScale);
  const [syncScroll, setSyncScroll] = useState(true);

  const cycleFontScale = () => {
    const order: FontScale[] = ['sm', 'md', 'lg'];
    const next = order[(order.indexOf(fontScale) + 1) % order.length];
    setFontScale(next);
    try {
      localStorage.setItem(FONT_SCALE_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  };

  const handleDualPaneScroll = (source: 'en' | 'zh') => {
    if (!syncScroll) return;
    if (syncLockRef.current && syncLockRef.current !== source) return;

    const srcEl = source === 'en' ? enPaneRef.current : zhPaneRef.current;
    const dstEl = source === 'en' ? zhPaneRef.current : enPaneRef.current;
    if (!srcEl || !dstEl) return;

    const srcMax = srcEl.scrollHeight - srcEl.clientHeight;
    const dstMax = dstEl.scrollHeight - dstEl.clientHeight;
    if (srcMax <= 0 || dstMax <= 0) return;

    const ratio = srcEl.scrollTop / srcMax;
    syncLockRef.current = source;
    dstEl.scrollTop = ratio * dstMax;

    if (syncTimerRef.current !== null) {
      window.clearTimeout(syncTimerRef.current);
    }
    syncTimerRef.current = window.setTimeout(() => {
      syncLockRef.current = null;
    }, 60);
  };

  // Unlimited Multi-Word Free Range-Select Mode (supports both sequential tapping AND start->end jump tapping!)
  const [rangeSelectMode, setRangeSelectMode] = useState(false);
  const [selectedRange, setSelectedRange] = useState<{
    seqNo: number;
    minWordIdx: number;
    maxWordIdx: number;
  } | null>(null);

  // Non-intrusive floating action pill for iPadOS / Touch native multi-word selection
  const [pendingTouchSel, setPendingTouchSel] = useState<ActiveSelection | null>(null);

  // Web Speech TTS state (word / paragraph / full-article read-aloud)
  const [ttsState, setTtsState] = useState<TTSState>(() => ttsEngine.getState());

  useEffect(() => {
    const unsub = ttsEngine.subscribe(setTtsState);
    return () => {
      unsub();
      ttsEngine.stop();
    };
  }, []);

  // Classify paragraphs semantically (headings, numbered takeaways, lists, quotes, body)
  const enrichedBlocks = useMemo<EnrichedBlock[]>(() => {
    if (!article) return [];
    const out: EnrichedBlock[] = [];
    let bodyCounter = 0;
    article.paragraphs.forEach((para, idx) => {
      const block = classifyParagraphBlock(para.en_text, idx, article.title);
      if (block.isDuplicateTitle) return;
      const isBodyLike = block.kind === 'body' || block.kind === 'blockquote';
      if (isBodyLike) bodyCounter += 1;
      out.push({
        para,
        block,
        bodyNum: isBodyLike ? bodyCounter : null,
      });
    });
    return out;
  }, [article]);

  const blockMap = useMemo(() => {
    const map = new Map<number, EnrichedBlock>();
    for (const item of enrichedBlocks) {
      map.set(item.para.seq_no, item);
    }
    return map;
  }, [enrichedBlocks]);

  // Clean TTS payload matching visible editorial text
  const ttsParagraphs = useMemo<TTSParagraph[]>(() => {
    return enrichedBlocks.map(({ para, block }) => ({
      seq_no: para.seq_no,
      en_text:
        block.kind === 'numbered_subheading' && block.badge
          ? `${block.badge}. ${block.displayText}`
          : block.displayText,
    }));
  }, [enrichedBlocks]);

  // Pre-tokenize clean displayText once per article (keeps selection offsets 100% exact)
  const tokenizedMap = useMemo(() => {
    const map = new Map<number, TokenPiece[]>();
    for (const { para, block } of enrichedBlocks) {
      map.set(para.seq_no, tokenizeParagraph(block.displayText));
    }
    return map;
  }, [enrichedBlocks]);

  // Reset per-article states
  useEffect(() => {
    setPeekSeqs({});
    setSelectedRange(null);
    setPendingTouchSel(null);
    ttsEngine.stop();
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
  }, [article?.id]);

  // Smoothly follow currently spoken paragraph during article read-aloud
  useEffect(() => {
    if (!ttsState.isPlaying || ttsState.activeParaSeq === null || !scrollRef.current) return;
    const el = scrollRef.current.querySelector(
      `[data-para-seq="${ttsState.activeParaSeq}"]`
    ) as HTMLElement | null;
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [ttsState.isPlaying, ttsState.activeParaSeq]);

  // Clear highlight range when exiting range mode
  useEffect(() => {
    if (!rangeSelectMode) {
      setSelectedRange(null);
    }
  }, [rangeSelectMode]);

  // Global selectionchange listener for iPadOS / iOS native long-press handle dragging
  useEffect(() => {
    if (!article) return;
    let debounceTimer: number | undefined;

    const inspectNativeSelection = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
        setPendingTouchSel(null);
        return;
      }
      const raw = sel.toString().trim();
      if (!raw || raw.length < 2 || !/[A-Za-z]/.test(raw)) {
        setPendingTouchSel(null);
        return;
      }

      const range = sel.getRangeAt(0);
      const startEl =
        range.startContainer.nodeType === Node.ELEMENT_NODE
          ? (range.startContainer as HTMLElement)
          : range.startContainer.parentElement;
      const paraEl = startEl?.closest?.('[data-en-para-seq]') as HTMLElement | null;
      if (!paraEl) return;

      const seqNo = Number(paraEl.dataset.enParaSeq);
      const item = blockMap.get(seqNo);
      if (!item) return;

      const isCoarse = window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 1024;
      if (!isCoarse) return;

      const cleanText = item.block.displayText;
      const snapped = snapRangeToWordBounds(range, cleanText);
      const finalText = snapped?.text || raw;
      const rect = range.getBoundingClientRect();
      const wordCount = finalText.split(/\s+/).filter(Boolean).length;

      if (wordCount >= 2 || finalText.length >= 3) {
        setPendingTouchSel({
          text: finalText,
          paragraphSeq: seqNo,
          paragraphText: cleanText,
          startOffset: snapped?.startOffset,
          contextSentence: extractContainingSentence(cleanText, snapped?.startOffset ?? 0),
          rect: { top: rect.top, left: rect.left, bottom: rect.bottom, width: rect.width },
          isSingleWord: wordCount === 1,
        });
      }
    };

    const handleSelectionChange = () => {
      window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(inspectNativeSelection, 220);
    };

    document.addEventListener('selectionchange', handleSelectionChange);
    return () => {
      window.clearTimeout(debounceTimer);
      document.removeEventListener('selectionchange', handleSelectionChange);
    };
  }, [article, blockMap]);

  // Handle jump-to-paragraph from right StudyDrawer
  useEffect(() => {
    if (!jumpTarget || !scrollRef.current) return;
    const el = scrollRef.current.querySelector(
      `[data-para-seq="${jumpTarget.seq}"]`
    ) as HTMLElement | null;
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setFlashedSeq(jumpTarget.seq);
      const timer = setTimeout(() => setFlashedSeq(null), 1500);
      return () => clearTimeout(timer);
    }
  }, [jumpTarget]);

  // Preserve reading position when switching translation modes
  const handleSwitchMode = (nextMode: TranslationMode) => {
    if (nextMode === translationMode) return;
    let anchorSeq: number | null = null;
    if (scrollRef.current) {
      const containerTop = scrollRef.current.getBoundingClientRect().top;
      const nodes = scrollRef.current.querySelectorAll<HTMLElement>('[data-para-seq]');
      for (const n of nodes) {
        const r = n.getBoundingClientRect();
        if (r.bottom >= containerTop + 40) {
          anchorSeq = Number(n.dataset.paraSeq);
          break;
        }
      }
    }
    onChangeTranslationMode(nextMode);
    if (anchorSeq !== null) {
      requestAnimationFrame(() => {
        const el = scrollRef.current?.querySelector(
          `[data-para-seq="${anchorSeq}"]`
        ) as HTMLElement | null;
        if (el) {
          el.scrollIntoView({ behavior: 'auto', block: 'start' });
        }
      });
    }
  };

  // Map lowercase surface forms & lemmas -> VocabItem for inline highlighting
  const vocabLookupMap = useMemo(() => {
    const map = new Map<string, VocabItem>();
    if (!article) return map;
    for (const v of article.vocab_items) {
      map.set(v.lemma.toLowerCase(), v);
      for (const sf of v.surface_forms) {
        map.set(sf.toLowerCase(), v);
      }
    }
    return map;
  }, [article]);

  // Compute active phrase text for Range-Select Mode
  const activeRangeDetails = useMemo(() => {
    if (!selectedRange || !article) return null;
    const item = blockMap.get(selectedRange.seqNo);
    const pieces = tokenizedMap.get(selectedRange.seqNo);
    if (!item || !pieces) return null;

    const words = pieces.filter((p) => p.isWord);
    const firstWord = words[selectedRange.minWordIdx];
    const lastWord = words[selectedRange.maxWordIdx];
    if (!firstWord || !lastWord) return null;

    const cleanText = item.block.displayText;
    const text = cleanText.slice(firstWord.start, lastWord.end).trim();
    const wordCount = selectedRange.maxWordIdx - selectedRange.minWordIdx + 1;
    return {
      seqNo: selectedRange.seqNo,
      paragraphText: cleanText,
      startOffset: firstWord.start,
      endOffset: lastWord.end,
      text,
      wordCount,
    };
  }, [selectedRange, article, blockMap, tokenizedMap]);

  // Desktop mouse drag selection with smart word-boundary snapping
  const handleParagraphMouseUp = (seqNo: number, paragraphText: string) => {
    if (window.matchMedia('(pointer: coarse)').matches) return;

    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;
    const raw = sel.toString().trim();
    if (!raw || raw.length < 2 || !/[A-Za-z]/.test(raw)) return;

    const range = sel.getRangeAt(0);
    const rect = range.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return;

    const snapped = snapRangeToWordBounds(range, paragraphText);
    const finalText = snapped?.text || raw;
    const wordCount = finalText.split(/\s+/).filter(Boolean).length;

    onSelectText({
      text: finalText,
      paragraphSeq: seqNo,
      paragraphText,
      startOffset: snapped?.startOffset,
      contextSentence: extractContainingSentence(paragraphText, snapped?.startOffset ?? 0),
      rect: { top: rect.top, left: rect.left, bottom: rect.bottom, width: rect.width },
      isSingleWord: wordCount === 1,
    });
  };

  const handleWordClick = (
    e: React.MouseEvent<HTMLSpanElement>,
    piece: TokenPiece,
    seqNo: number,
    paragraphText: string
  ) => {
    // Do not hijack an active multi-word native selection
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed && sel.toString().trim().split(/\s+/).length >= 2) {
      return;
    }

    e.stopPropagation();
    const clean = piece.text.replace(/^['-]+|['-]+$/g, '');
    const rect = e.currentTarget.getBoundingClientRect();

    // Unlimited Free Multi-Word Range-Select Mode:
    // Tap words sequentially (1 -> 2 -> 3 -> 4...) OR tap start & jump to end; never interrupts until user taps "AI 精解"!
    if (rangeSelectMode) {
      setSelectedRange((prev) => {
        if (!prev || prev.seqNo !== seqNo) {
          return { seqNo, minWordIdx: piece.wordIdx, maxWordIdx: piece.wordIdx };
        }
        if (piece.wordIdx < prev.minWordIdx) {
          return { ...prev, minWordIdx: piece.wordIdx };
        }
        if (piece.wordIdx > prev.maxWordIdx) {
          return { ...prev, maxWordIdx: piece.wordIdx };
        }
        // Tapping inside or on boundaries allows easy trimming/deselecting
        if (prev.minWordIdx === prev.maxWordIdx && piece.wordIdx === prev.minWordIdx) {
          return null;
        }
        if (piece.wordIdx === prev.maxWordIdx) {
          return { ...prev, maxWordIdx: prev.maxWordIdx - 1 };
        }
        if (piece.wordIdx === prev.minWordIdx) {
          return { ...prev, minWordIdx: prev.minWordIdx + 1 };
        }
        return { ...prev, maxWordIdx: piece.wordIdx };
      });
      return;
    }

    // Standard single-word tap lookup
    setPendingTouchSel(null);
    onSelectText({
      text: clean,
      paragraphSeq: seqNo,
      paragraphText,
      startOffset: piece.start,
      contextSentence: extractContainingSentence(paragraphText, piece.start),
      rect: { top: rect.top, left: rect.left, bottom: rect.bottom, width: rect.width },
      isSingleWord: true,
    });
  };

  const handleConfirmRangeLookup = () => {
    if (!activeRangeDetails) return;
    const isSingle = activeRangeDetails.wordCount === 1;
    onSelectText({
      text: activeRangeDetails.text,
      paragraphSeq: activeRangeDetails.seqNo,
      paragraphText: activeRangeDetails.paragraphText,
      startOffset: activeRangeDetails.startOffset,
      contextSentence: extractContainingSentence(
        activeRangeDetails.paragraphText,
        activeRangeDetails.startOffset
      ),
      rect: {
        top: window.innerHeight / 2,
        left: window.innerWidth / 2,
        bottom: window.innerHeight / 2,
        width: 0,
      },
      isSingleWord: isSingle,
    });
  };

  const renderInteractiveText = (text: string, seqNo: number, leadInEnd?: number) => {
    const pieces = tokenizedMap.get(seqNo) || tokenizeParagraph(text);
    const activeStart =
      rangeSelectMode && activeRangeDetails?.seqNo === seqNo ? activeRangeDetails.startOffset : -1;
    const activeEnd =
      rangeSelectMode && activeRangeDetails?.seqNo === seqNo ? activeRangeDetails.endOffset : -1;

    return pieces.map((piece, idx) => {
      const inRange = activeStart !== -1 && piece.start >= activeStart && piece.end <= activeEnd;
      const isRangeStart = inRange && piece.start === activeStart;
      const isRangeEnd = inRange && piece.end === activeEnd;
      const isLeadIn = Boolean(leadInEnd && piece.end <= leadInEnd);

      if (!piece.isWord) {
        return (
          <span
            key={idx}
            data-tok-start={piece.start}
            className={`${inRange ? 'range-hl' : ''} ${isLeadIn ? 'font-semibold' : ''}`.trim() || undefined}
          >
            {piece.text}
          </span>
        );
      }

      const clean = piece.text.replace(/^['-]+|['-]+$/g, '');
      const hit = highlightVocab ? vocabLookupMap.get(clean.toLowerCase()) : undefined;

      let cls = 'word-token';
      if (isLeadIn) cls += ' font-semibold';
      if (inRange) {
        cls += ' range-hl';
        if (isRangeStart) cls += ' range-hl-start';
        if (isRangeEnd) cls += ' range-hl-end';
      } else if (hit) {
        cls += hit.is_polysemy ? ' word-token-polysemy' : ' word-token-vocab';
      }

      return (
        <span
          key={idx}
          data-tok-start={piece.start}
          className={cls}
          onClick={(e) => handleWordClick(e, piece, seqNo, text)}
          title={
            rangeSelectMode
              ? '轻点自由扩展或微调连选范围，选完点底部按钮查看释义'
              : hit
              ? `${hit.lemma} · ${hit.context_meaning}${hit.is_polysemy ? ' (熟词僻义)' : ''}`
              : '点击查词'
          }
        >
          {piece.text}
        </span>
      );
    });
  };

  /** Editorial renderer for all 5 semantic block kinds (keeps selection & word lookup 100% intact). */
  const renderEnglishBlock = (item: EnrichedBlock) => {
    const { para, block } = item;
    const seqNo = para.seq_no;
    const text = block.displayText;

    if (block.kind === 'numbered_subheading') {
      return (
        <div className="flex items-start gap-2.5">
          <span
            className="mt-1 inline-flex items-center justify-center min-w-[1.5rem] h-6 px-1.5 rounded-md text-xs font-mono font-bold shrink-0 select-none"
            style={{
              backgroundColor: 'var(--accent-primary-soft)',
              color: 'var(--accent-primary)',
            }}
          >
            {block.badge}
          </span>
          <h3
            data-en-para-seq={seqNo}
            className="reading-subheading reading-selectable m-0 flex-1 min-w-0"
            style={{ color: 'var(--text-primary)' }}
            onMouseUp={() => handleParagraphMouseUp(seqNo, text)}
          >
            {renderInteractiveText(text, seqNo)}
          </h3>
        </div>
      );
    }

    if (block.kind === 'subheading') {
      return (
        <h2
          data-en-para-seq={seqNo}
          className="reading-subheading reading-selectable m-0 pl-3 border-l-[3px]"
          style={{
            borderColor: 'var(--accent-primary)',
            color: 'var(--text-primary)',
          }}
          onMouseUp={() => handleParagraphMouseUp(seqNo, text)}
        >
          {renderInteractiveText(text, seqNo)}
        </h2>
      );
    }

    if (block.kind === 'list_item') {
      return (
        <div className="flex items-start gap-2.5 pl-1">
          <span
            className="mt-[0.72rem] w-1.5 h-1.5 rounded-full shrink-0 select-none"
            style={{ backgroundColor: 'var(--accent-primary)' }}
          />
          <p
            data-en-para-seq={seqNo}
            className="reading-paragraph reading-selectable m-0 flex-1 min-w-0"
            onMouseUp={() => handleParagraphMouseUp(seqNo, text)}
          >
            {renderInteractiveText(text, seqNo, block.leadInEnd)}
          </p>
        </div>
      );
    }

    if (block.kind === 'blockquote') {
      return (
        <blockquote
          data-en-para-seq={seqNo}
          className="reading-blockquote reading-selectable m-0 pl-4 pr-3 py-2 border-l-2 rounded-r-xl"
          style={{
            borderColor: 'var(--accent-amber)',
            backgroundColor: 'var(--bg-surface)',
            color: 'var(--text-secondary)',
          }}
          onMouseUp={() => handleParagraphMouseUp(seqNo, text)}
        >
          {renderInteractiveText(text, seqNo)}
        </blockquote>
      );
    }

    return (
      <p
        data-en-para-seq={seqNo}
        className="reading-paragraph reading-selectable m-0"
        onMouseUp={() => handleParagraphMouseUp(seqNo, text)}
      >
        {renderInteractiveText(text, seqNo)}
      </p>
    );
  };

  const fullTextAlignment = useMemo(
    () =>
      alignFullTranslationRows(
        enrichedBlocks.map((item) => ({ block: item.block, zhText: item.para.zh_text })),
        article?.full_translation || ''
      ),
    [enrichedBlocks, article?.full_translation]
  );

  if (loading) {
    return (
      <div
        className="flex-1 flex items-center justify-center text-sm"
        style={{ color: 'var(--text-muted)' }}
      >
        正在加载精读文章...
      </div>
    );
  }

  if (!article) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
        <div
          className="w-12 h-12 rounded-2xl flex items-center justify-center"
          style={{
            backgroundColor: 'var(--accent-primary-soft)',
            color: 'var(--accent-primary)',
          }}
        >
          <FileText className="w-6 h-6" />
        </div>
        <h2 className="text-base font-semibold">欢迎使用 KaoyanRead AI 精读工作台</h2>
        <p className="text-xs max-w-md leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          请从左侧选择一篇文章开始精读，或点击右上角「抓取新刊」获取最新外刊候选池。
        </p>
      </div>
    );
  }

  const fullZhParagraphs = fullTextAlignment.rawParagraphs;
  const canRowAlignFullText = fullTextAlignment.canRowAlign;

  const pendingWordCount = pendingTouchSel
    ? pendingTouchSel.text.split(/\s+/).filter(Boolean).length
    : 0;

  return (
    <main className="flex-1 min-w-0 h-full flex flex-col overflow-hidden relative">
      {/* Sticky Reader Mode Toolbar */}
      <div
        className="shrink-0 border-b px-3 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2 no-drag-chrome"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        {/* 3 Translation Modes (concise labels on phones, full labels on >= sm) */}
        <div
          className="flex items-center p-0.5 rounded-lg border text-xs font-medium shrink-0"
          style={{
            backgroundColor: 'var(--bg-muted)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          {(
            [
              { id: 'english_only', label: '纯英文盲读', shortLabel: '纯英文', icon: Eye },
              { id: 'paragraph', label: '逐段对照', shortLabel: '逐段', icon: Layers },
              { id: 'full_text', label: '全文整体', shortLabel: '全文', icon: Columns2 },
            ] as const
          ).map(({ id, label, shortLabel, icon: Icon }) => {
            const active = translationMode === id;
            return (
              <button
                key={id}
                onClick={() => handleSwitchMode(id)}
                className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 rounded-md transition-all cursor-pointer whitespace-nowrap"
                style={{
                  backgroundColor: active ? 'var(--bg-elevated)' : 'transparent',
                  color: active ? 'var(--accent-primary)' : 'var(--text-secondary)',
                  boxShadow: active ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
                }}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="sm:hidden">{shortLabel}</span>
                <span className="hidden sm:inline">{label}</span>
              </button>
            );
          })}
        </div>

        {/* Right Quick Controls */}
        <div className="flex items-center gap-1.5 sm:gap-2 text-xs shrink-0 flex-wrap">
          {/* Full-article Read-Aloud Toggle */}
          {ttsState.supported && (
            <button
              onClick={() => {
                if (ttsState.isActive) {
                  ttsEngine.togglePlayPause();
                } else {
                  ttsEngine.playArticle(ttsParagraphs, 0, false);
                }
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border cursor-pointer transition-colors font-medium whitespace-nowrap"
              style={{
                backgroundColor: ttsState.isActive
                  ? 'var(--accent-primary)'
                  : 'var(--bg-elevated)',
                borderColor: ttsState.isActive ? 'var(--accent-primary)' : 'var(--border-subtle)',
                color: ttsState.isActive ? '#fff' : 'var(--text-secondary)',
              }}
              title="整篇连续朗读（支持底部播放器一键切换美音/英音、语速和单段循环）"
            >
              {ttsState.isPlaying ? (
                <Pause className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <Volume2 className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{ttsState.isPlaying ? '暂停' : ttsState.isPaused ? '继续' : '朗读'}</span>
            </button>
          )}

          <button
            onClick={() => setRangeSelectMode((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border cursor-pointer transition-colors font-medium whitespace-nowrap"
            style={{
              backgroundColor: rangeSelectMode
                ? 'var(--accent-amber-soft)'
                : 'var(--bg-elevated)',
              borderColor: rangeSelectMode ? 'var(--accent-amber)' : 'var(--border-subtle)',
              color: rangeSelectMode ? 'var(--accent-amber)' : 'var(--text-secondary)',
            }}
            title="依次点选或跳点首尾词，选完后点底部按钮查看释义"
          >
            <TextSelect className="w-3.5 h-3.5 shrink-0" />
            <span>{rangeSelectMode ? '退出连选' : '连选短语'}</span>
          </button>

          <button
            onClick={cycleFontScale}
            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border cursor-pointer transition-colors whitespace-nowrap"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
            title="切换正文字号（紧凑 / 标准 / 舒展）"
          >
            <ALargeSmall className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">
              {fontScale === 'sm' ? '字小' : fontScale === 'lg' ? '字大' : '字中'}
            </span>
          </button>

          <button
            onClick={onToggleHighlightVocab}
            className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 rounded-lg border cursor-pointer transition-colors whitespace-nowrap"
            style={{
              backgroundColor: highlightVocab
                ? 'var(--accent-primary-soft)'
                : 'var(--bg-elevated)',
              borderColor: highlightVocab ? 'var(--accent-primary)' : 'var(--border-subtle)',
              color: highlightVocab ? 'var(--accent-primary)' : 'var(--text-secondary)',
            }}
            title="在原文中标注考研核心词汇与熟词僻义"
          >
            <Highlighter className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">考研词高亮</span>
          </button>

          <button
            onClick={onToggleRead}
            className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 rounded-lg border cursor-pointer transition-colors whitespace-nowrap"
            style={{
              backgroundColor: article.is_read
                ? 'var(--accent-emerald-soft)'
                : 'var(--bg-elevated)',
              borderColor: article.is_read ? 'var(--accent-emerald)' : 'var(--border-subtle)',
              color: article.is_read ? 'var(--accent-emerald)' : 'var(--text-secondary)',
            }}
          >
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>{article.is_read ? '已读' : '标记已读'}</span>
          </button>
        </div>
      </div>

      {/* Inline guidance banner when Phrase Range-Select Mode is active */}
      {rangeSelectMode && (
        <div
          className="shrink-0 px-4 py-2 text-xs border-b flex items-center justify-between gap-2"
          style={{
            backgroundColor: 'var(--accent-amber-soft)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--accent-amber)',
          }}
        >
          <span>
            {activeRangeDetails
              ? `已无缝高亮 ${activeRangeDetails.wordCount} 词：可继续点击前后任意词扩展范围（不限词数），选好后点底部按钮查看释义`
              : '自由连选模式已开启：可逐词连点，或直接点起点词与终点词（不限词数），选好后点底部按钮查看释义'}
          </span>
          <button
            onClick={() => setRangeSelectMode(false)}
            className="underline shrink-0 cursor-pointer font-medium"
          >
            完成退出
          </button>
        </div>
      )}

      {/* Scrollable Reading Surface */}
      <div ref={scrollRef} className="flex-1 scroll-pane safe-bottom px-4 sm:px-8 lg:px-12 py-6 sm:py-9">
        <article
          className={`reading-scale-${fontScale} ${
            translationMode === 'full_text' ? 'max-w-6xl mx-auto' : 'max-w-[68ch] mx-auto'
          }`}
        >
          {/* Article Masthead */}
          <header
            className="pb-6 mb-7 border-b space-y-3"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            {sampleReader && (
              <div className="space-y-1">
                <p className="text-sm font-semibold" style={{ color: 'var(--accent-primary)' }}>单篇样刊体验版 · 共 1 篇</p>
                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>本版仅供试读，不更新期刊，不提供实时 AI 精解或摘要评分。</p>
                <SampleVersions />
              </div>
            )}
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs">
              <span
                className="font-semibold px-2 py-0.5 rounded-md"
                style={{
                  backgroundColor:
                    article.tier === 'intensive'
                      ? 'var(--accent-amber-soft)'
                      : 'var(--accent-primary-soft)',
                  color:
                    article.tier === 'intensive'
                      ? 'var(--accent-amber)'
                      : 'var(--accent-primary)',
                }}
              >
                {article.tier === 'intensive' ? '今日核心精读' : '拓展阅读'}
              </span>
              <span
                className="px-2 py-0.5 rounded-md"
                style={{ backgroundColor: 'var(--bg-muted)', color: 'var(--text-secondary)' }}
              >
                {article.category}
              </span>
              <span style={{ color: 'var(--text-secondary)' }}>{article.source_name}</span>
              <span style={{ color: 'var(--text-muted)' }}>
                {article.word_count} 词 / 约 {article.read_minutes} 分钟
              </span>
              <span className="font-medium" style={{ color: 'var(--accent-amber)' }}>
                英语{examType === 1 ? '一' : '二'}适配{' '}
                {examType === 1 ? article.fit_exam1 : article.fit_exam2}/5
              </span>
              <button
                onClick={() => {
                  scrollRef.current
                    ?.querySelector('#summary-check-section')
                    ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border cursor-pointer hover:opacity-85 shrink-0"
                style={{
                  backgroundColor: 'var(--accent-primary-soft)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--accent-primary)',
                }}
                title={sampleReader ? "跳转到文末摘要练习" : "跳转到文末提交中/英文主旨总结并由 AI 严苛评分"}
              >
                <PenLine className="w-3 h-3" />
                <span>{sampleReader ? '摘要自评' : '写总结评分'}</span>
              </button>
              <a
                href={article.source_url.split('#ed=')[0]}
                target="_blank"
                rel="noreferrer"
                className="ml-auto inline-flex items-center gap-1 hover:underline shrink-0"
                style={{ color: 'var(--accent-primary)' }}
              >
                原文 <ExternalLink className="w-3 h-3" />
              </a>
            </div>

            <h1 className="font-editorial text-2xl sm:text-3xl font-bold leading-tight tracking-tight">
              {article.title}
            </h1>

            {translationMode !== 'english_only' && article.title_zh && (
              <p className="text-base font-medium" style={{ color: 'var(--text-secondary)' }}>
                {article.title_zh}
              </p>
            )}

            {article.editorial_note && (
              <div
                className="p-3 rounded-xl border text-xs leading-relaxed flex items-start gap-2"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                <Sparkles
                  className="w-4 h-4 shrink-0 mt-0.5"
                  style={{ color: 'var(--accent-amber)' }}
                />
                <div>
                  <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                    教研选篇点评：
                  </span>
                  {article.editorial_note}
                </div>
              </div>
            )}

            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {sampleReader ? '轻点单词查看文中义；拖选短语或句子查看译文。点段落左侧的喇叭可从该段开始朗读。' : '提示：轻点单词秒查词典与考频（弹窗内可一键「AI 拆解所在整句」）；多词精解可鼠标拖选，或在 iPad 开启顶部「连选短语」自由点选任意长度短语。'}
            </div>
          </header>

          {/* MODE 1 & MODE 2: English Only / Paragraph-by-Paragraph */}
          {translationMode !== 'full_text' && (
            <div>
              {enrichedBlocks.map((item, idx) => {
                const { para, block, bodyNum } = item;
                const prevKind = idx > 0 ? enrichedBlocks[idx - 1].block.kind : null;
                const isHeading =
                  block.kind === 'subheading' || block.kind === 'numbered_subheading';
                const prevWasHeading =
                  prevKind === 'subheading' || prevKind === 'numbered_subheading';

                // Editorial vertical rhythm (Gestalt proximity: tighter below headings & between list items)
                const spacingClass =
                  idx === 0
                    ? ''
                    : isHeading
                    ? 'mt-7 pt-1'
                    : prevWasHeading
                    ? 'mt-2'
                    : block.kind === 'list_item' && prevKind === 'list_item'
                    ? 'mt-1.5'
                    : 'mt-4';

                const isPeekOpen = Boolean(peekSeqs[para.seq_no]);
                const showZh = translationMode === 'paragraph' || isPeekOpen;
                const isFlashed = flashedSeq === para.seq_no;
                const isSpeakingThis =
                  ttsState.isActive && ttsState.activeParaSeq === para.seq_no;

                return (
                  <div
                    key={para.seq_no}
                    data-para-seq={para.seq_no}
                    className={`group relative px-2.5 py-1.5 -mx-2.5 rounded-xl transition-all ${spacingClass} ${
                      isFlashed ? 'para-flash' : ''
                    }`}
                    style={
                      isSpeakingThis
                        ? {
                            backgroundColor: 'var(--accent-primary-soft)',
                            boxShadow: 'inset 3px 0 0 var(--accent-primary)',
                          }
                        : undefined
                    }
                  >
                    <div className="flex items-start gap-2 sm:gap-3">
                      {/* Decluttered Left Gutter: Body Seq · Speaker · Peek Translation Icon */}
                      <div className="flex flex-col items-center gap-1 pt-1 w-7 shrink-0 select-none">
                        {bodyNum !== null && (
                          <span
                            className="text-[11px] font-mono leading-none"
                            style={{
                              color: isSpeakingThis
                                ? 'var(--accent-primary)'
                                : 'var(--text-muted)',
                              fontWeight: isSpeakingThis ? 700 : 400,
                            }}
                          >
                            {bodyNum}
                          </span>
                        )}

                        <div className="flex flex-col items-center gap-0.5">
                          {ttsState.supported && (
                            <button
                              onClick={() => {
                                if (isSpeakingThis) {
                                  ttsEngine.togglePlayPause();
                                } else {
                                  ttsEngine.playArticle(ttsParagraphs, para.seq_no, false);
                                }
                              }}
                              className={`p-1 rounded-md transition-opacity cursor-pointer ${
                                isSpeakingThis
                                  ? 'opacity-100'
                                  : 'opacity-40 sm:opacity-30 group-hover:opacity-100'
                              }`}
                              style={{
                                color: isSpeakingThis
                                  ? 'var(--accent-primary)'
                                  : 'var(--text-muted)',
                              }}
                              title={
                                isSpeakingThis && ttsState.isPlaying
                                  ? '暂停朗读'
                                  : '从此处开始朗读'
                              }
                              aria-label="从此处开始朗读"
                            >
                              {isSpeakingThis && ttsState.isPlaying ? (
                                <Pause className="w-3.5 h-3.5" />
                              ) : (
                                <Volume2 className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}

                          {translationMode === 'english_only' && para.zh_text && (
                            <button
                              onClick={() =>
                                setPeekSeqs((prev) => ({
                                  ...prev,
                                  [para.seq_no]: !prev[para.seq_no],
                                }))
                              }
                              className={`p-1 rounded-md transition-opacity cursor-pointer ${
                                isPeekOpen
                                  ? 'opacity-100'
                                  : 'opacity-45 sm:opacity-30 group-hover:opacity-100'
                              }`}
                              style={{
                                backgroundColor: isPeekOpen
                                  ? 'var(--accent-primary-soft)'
                                  : 'transparent',
                                color: isPeekOpen
                                  ? 'var(--accent-primary)'
                                  : 'var(--text-muted)',
                              }}
                              title={isPeekOpen ? '收起本段译文' : '查看本段译文'}
                              aria-label={isPeekOpen ? '收起本段译文' : '查看本段译文'}
                            >
                              <Languages className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Right Content Column */}
                      <div className="flex-1 min-w-0 space-y-2">
                        {renderEnglishBlock(item)}

                        {showZh && para.zh_text && (
                          <div
                            className={`pl-3.5 border-l-2 py-1 rounded-r-lg ${
                              isHeading
                                ? 'text-[14.5px] font-semibold leading-6'
                                : 'text-[14.5px] leading-7'
                            }`}
                            style={{
                              borderColor: 'var(--accent-primary)',
                              backgroundColor: 'var(--bg-surface)',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            {para.zh_text}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* MODE 3: Full-Text Context-Polished Translation (Dual-Strategy Zero-Drift Layout) */}
          {translationMode === 'full_text' && (
            <div className="space-y-6">
              {article.structure_summary && (
                <div
                  className="p-4 rounded-2xl border space-y-1.5"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <div
                    className="text-xs font-semibold flex items-center gap-1.5"
                    style={{ color: 'var(--accent-primary)' }}
                  >
                    <ListTree className="w-4 h-4" />
                    篇章行文逻辑脉络
                  </div>
                  <p
                    className="text-sm leading-relaxed m-0"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {article.structure_summary}
                  </p>
                </div>
              )}

              {canRowAlignFullText ? (
                /* Strategy A: Row-Aligned Side-by-Side Bilingual Grid (100% Zero Drift) */
                <div
                  className="rounded-2xl border overflow-hidden"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  {/* Column Headers */}
                  <div
                    className="hidden lg:grid grid-cols-2 gap-8 px-6 py-3 border-b text-xs font-semibold"
                    style={{
                      backgroundColor: 'var(--bg-muted)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <span className="uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                      Original English Text
                    </span>
                    <div className="flex items-center justify-between gap-2">
                      <span style={{ color: 'var(--accent-primary)' }}>
                        篇章级润色全文译文
                      </span>
                      <span
                        className="text-[11px] font-normal"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        逐段水平精准对齐 · 零滚动偏差
                      </span>
                    </div>
                  </div>

                  {/* Paired Bilingual Rows */}
                  <div className="px-4 sm:px-6 py-4">
                    {enrichedBlocks.map((item, idx) => {
                      const { para, block } = item;
                      const zhText = fullTextAlignment.alignedRows[idx] || para.zh_text || '';
                      const prevKind = idx > 0 ? enrichedBlocks[idx - 1].block.kind : null;
                      const isHeading =
                        block.kind === 'subheading' || block.kind === 'numbered_subheading';
                      const zhIsHeading = shouldRenderChineseAsHeading(zhText, isHeading);
                      const prevWasHeading =
                        prevKind === 'subheading' || prevKind === 'numbered_subheading';
                      const isFlashed = flashedSeq === para.seq_no;
                      const isSpeakingThis =
                        ttsState.isActive && ttsState.activeParaSeq === para.seq_no;

                      const rowSpacing =
                        idx === 0
                          ? ''
                          : isHeading
                          ? 'mt-6 pt-3 border-t'
                          : prevWasHeading
                          ? 'mt-1.5'
                          : block.kind === 'list_item' && prevKind === 'list_item'
                          ? 'mt-1.5'
                          : 'mt-3.5';

                      return (
                        <div
                          key={para.seq_no}
                          data-para-seq={para.seq_no}
                          className={`grid grid-cols-1 lg:grid-cols-2 gap-3 lg:gap-8 px-2.5 py-2 -mx-2.5 rounded-xl transition-colors ${rowSpacing} ${
                            isFlashed ? 'para-flash' : ''
                          }`}
                          style={{
                            borderColor: isHeading ? 'var(--border-subtle)' : undefined,
                            ...(isSpeakingThis
                              ? {
                                  backgroundColor: 'var(--accent-primary-soft)',
                                  boxShadow: 'inset 3px 0 0 var(--accent-primary)',
                                }
                              : {}),
                          }}
                        >
                          {/* Left English Block */}
                          <div className="min-w-0">{renderEnglishBlock(item)}</div>

                          {/* Right Mirrored Chinese Block */}
                          <div
                            className="min-w-0 lg:border-l lg:pl-7"
                            style={{ borderColor: 'var(--border-subtle)' }}
                          >
                            {zhIsHeading ? (
                              <div
                                className="text-[15.5px] font-bold leading-snug pt-0.5"
                                style={{ color: 'var(--text-primary)' }}
                              >
                                {zhText}
                              </div>
                            ) : block.kind === 'list_item' ? (
                              <div className="flex items-start gap-2 text-[15px] leading-7">
                                <span
                                  className="mt-2.5 w-1.5 h-1.5 rounded-full shrink-0"
                                  style={{ backgroundColor: 'var(--accent-primary)' }}
                                />
                                <p className="m-0" style={{ color: 'var(--text-secondary)' }}>
                                  {zhText.replace(/^[-*•–—]\s+/, '')}
                                </p>
                              </div>
                            ) : block.kind === 'blockquote' ? (
                              <blockquote
                                className="m-0 pl-3 border-l-2 italic text-[14.5px] leading-7"
                                style={{
                                  borderColor: 'var(--accent-amber)',
                                  color: 'var(--text-secondary)',
                                }}
                              >
                                {zhText}
                              </blockquote>
                            ) : (
                              <p
                                className="m-0 text-[15px] leading-8"
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                {zhText}
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                /* Strategy B: Merged-Paragraph Articles -> Dual Equal-Height Synced Scroll Panes (No Sticky Trap) */
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
                  <div
                    className="rounded-2xl border flex flex-col overflow-hidden lg:h-[calc(100dvh-13.5rem)]"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <div
                      className="shrink-0 px-5 py-3 text-xs font-semibold uppercase tracking-wider border-b"
                      style={{
                        backgroundColor: 'var(--bg-muted)',
                        color: 'var(--text-muted)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      Original English Text
                    </div>
                    <div
                      ref={enPaneRef}
                      onScroll={() => handleDualPaneScroll('en')}
                      className="flex-1 lg:scroll-pane p-5 sm:p-6 space-y-4"
                    >
                      {enrichedBlocks.map((item) => (
                        <div
                          key={item.para.seq_no}
                          data-para-seq={item.para.seq_no}
                          className={`p-1.5 -mx-1.5 rounded-lg ${
                            flashedSeq === item.para.seq_no ? 'para-flash' : ''
                          }`}
                        >
                          {renderEnglishBlock(item)}
                        </div>
                      ))}
                    </div>
                  </div>

                  <div
                    className="rounded-2xl border flex flex-col overflow-hidden lg:h-[calc(100dvh-13.5rem)]"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <div
                      className="shrink-0 px-5 py-2.5 text-xs font-semibold border-b flex items-center justify-between gap-2"
                      style={{
                        backgroundColor: 'var(--bg-muted)',
                        color: 'var(--accent-primary)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <span>篇章级润色全文译文</span>
                      <button
                        onClick={() => setSyncScroll((v) => !v)}
                        className="hidden lg:inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-medium cursor-pointer hover:opacity-85"
                        style={{
                          backgroundColor: syncScroll
                            ? 'var(--accent-primary-soft)'
                            : 'var(--bg-surface)',
                          borderColor: syncScroll
                            ? 'var(--accent-primary)'
                            : 'var(--border-subtle)',
                          color: syncScroll ? 'var(--accent-primary)' : 'var(--text-muted)',
                        }}
                        title="开启后左右两栏按比例联动滚动；关闭后可各自独立翻阅"
                      >
                        {syncScroll ? (
                          <Link2 className="w-3 h-3" />
                        ) : (
                          <Unlink2 className="w-3 h-3" />
                        )}
                        <span>{syncScroll ? '同步滚动：开' : '同步滚动：关'}</span>
                      </button>
                    </div>
                    <div
                      ref={zhPaneRef}
                      onScroll={() => handleDualPaneScroll('zh')}
                      className="flex-1 lg:scroll-pane p-5 sm:p-6 space-y-4 text-[15px] leading-8"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {fullZhParagraphs.map((zp, i) =>
                        isChineseSubheading(zp) ? (
                          <h3
                            key={i}
                            className="m-0 pt-2 text-[15.5px] font-bold leading-snug"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {zp}
                          </h3>
                        ) : (
                          <p key={i} className="m-0" style={{ color: 'var(--text-secondary)' }}>
                            {zp}
                          </p>
                        )
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Post-Reading Summary & Strict Kaoyan AI Evaluation */}
          <SummaryCheckCard article={article} examType={examType} />

          {/* Bottom Reading Spacer */}
          <div className="h-28" />
        </article>
      </div>

      {/* Floating Mini Audio Player Bar */}
      <AudioPlayerBar
        ttsState={ttsState}
        hasBottomConflict={Boolean(
          (rangeSelectMode && activeRangeDetails) || (!rangeSelectMode && pendingTouchSel)
        )}
      />

      {/* Floating Action Bar for Unlimited Free Range-Select Mode */}
      {rangeSelectMode && activeRangeDetails && (
        <div
          data-selection-popover="true"
          className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 flex items-center gap-2 px-3.5 py-2 rounded-full shadow-2xl border max-w-[92vw]"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--accent-amber)',
            color: 'var(--text-primary)',
          }}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <span
            className="text-xs font-semibold px-2 py-0.5 rounded-full shrink-0"
            style={{
              backgroundColor: 'var(--accent-amber-soft)',
              color: 'var(--accent-amber)',
            }}
          >
            已选 {activeRangeDetails.wordCount} 词
          </span>
          <span
            className="hidden sm:inline font-editorial text-xs truncate max-w-[200px]"
            style={{ color: 'var(--text-secondary)' }}
          >
            “{activeRangeDetails.text}”
          </span>
          <button
            onClick={handleConfirmRangeLookup}
            className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full cursor-pointer transition-opacity hover:opacity-90 shrink-0"
            style={{
              backgroundColor: 'var(--accent-primary)',
              color: '#fff',
            }}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{activeRangeDetails.wordCount === 1 ? '查词' : sampleReader ? '查看译文' : 'AI 精解'}</span>
          </button>
          <button
            onClick={() => setSelectedRange(null)}
            className="inline-flex items-center gap-1 text-xs px-2 py-1.5 rounded-full hover:opacity-80 cursor-pointer shrink-0"
            style={{
              backgroundColor: 'var(--bg-muted)',
              color: 'var(--text-secondary)',
            }}
            title="清空重选"
          >
            <RotateCcw className="w-3 h-3" />
            <span>清空</span>
          </button>
        </div>
      )}

      {/* Non-intrusive Bottom Action Pill for iPadOS / Touch Native Multi-Word Selection */}
      {!rangeSelectMode && pendingTouchSel && (
        <div
          data-selection-popover="true"
          className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 flex items-center gap-1.5 px-3 py-2 rounded-full shadow-2xl border"
          style={{
            backgroundColor: 'var(--accent-primary)',
            borderColor: 'var(--accent-primary)',
            color: '#fff',
          }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            onClick={() => {
              const sel = pendingTouchSel;
              setPendingTouchSel(null);
              window.getSelection()?.removeAllRanges();
              onSelectText(sel);
            }}
            className="inline-flex items-center gap-1.5 text-xs font-semibold px-1.5 py-0.5 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>
              {pendingWordCount > 1
                ? `${sampleReader ? "查看译文" : "AI 精解所选内容"}（${pendingWordCount} 词）`
                : `查词 / 精解 “${pendingTouchSel.text}”`}
            </span>
          </button>
          <button
            onClick={() => {
              setPendingTouchSel(null);
              window.getSelection()?.removeAllRanges();
            }}
            className="p-1 rounded-full hover:bg-white/20 cursor-pointer"
            aria-label="取消选区"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </main>
  );
}
