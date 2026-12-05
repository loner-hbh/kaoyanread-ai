/**
 * Editorial typography & semantic block classifier for KaoyanRead AI.
 *
 * Recognizes both structured Markdown markers from the upgraded fetcher (`## `, `- `, `> `)
 * and legacy plain-text patterns (numbered takeaways, unpunctuated section headings,
 * question subheadings, bulleted items, and duplicate leading titles) so both historical
 * and future editions render with magazine-grade hierarchy.
 */

export type BlockKind =
  | 'subheading'
  | 'numbered_subheading'
  | 'list_item'
  | 'blockquote'
  | 'body';

export interface ParsedBlock {
  kind: BlockKind;
  /** Clean text rendered inside the block (used consistently for tokenization & selection offsets). */
  displayText: string;
  /** Optional number label for `numbered_subheading` (e.g. "1", "2"). */
  badge?: string;
  /** Character index where an optional bold lead-in ends inside `displayText` (for list items). */
  leadInEnd?: number;
  /** True when a leading paragraph duplicates the article title verbatim. */
  isDuplicateTitle: boolean;
}

function normalizeForCompare(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

/**
 * Detect short lead-in phrases at the start of a list item, such as:
 * - "L1: Information retrieval. Answers high-volume..." -> bold up to "retrieval."
 * - "Life #1: The path you're on now. What is..." -> bold up to "now."
 * - "An AI teammate:" -> bold up to ":"
 */
function detectListLeadInEnd(text: string): number | undefined {
  // Pattern 1: "Label: Short Title. Rest of sentence..."
  const colonSentence = text.match(/^([A-Za-z0-9#\s-]{2,28}:\s+[^.!?]{2,45}[.!?])\s+\S/);
  if (colonSentence) {
    return colonSentence[1].length;
  }
  // Pattern 2: "Short Label: Rest of sentence..."
  const shortColon = text.match(/^([A-Za-z0-9#\s-]{2,36}:)\s+\S/);
  if (shortColon) {
    return shortColon[1].length;
  }
  return undefined;
}

export function classifyParagraphBlock(
  rawText: string,
  index: number,
  articleTitle: string
): ParsedBlock {
  const trimmed = (rawText || '').trim();
  const plainForTitle = trimmed.replace(/^(?:#{1,6}\s+|[-*•]\s+|>\s+)/, '');

  if (index === 0 && normalizeForCompare(plainForTitle) === normalizeForCompare(articleTitle)) {
    return {
      kind: 'body',
      displayText: plainForTitle,
      isDuplicateTitle: true,
    };
  }

  // 1. Explicit Markdown heading (`## ...`)
  const mdHead = trimmed.match(/^#{1,6}\s+(.+)$/);
  if (mdHead) {
    const body = mdHead[1].trim();
    const numInHead = body.match(/^(\d{1,2})[\.\)]\s+(.+)$/);
    if (numInHead) {
      return {
        kind: 'numbered_subheading',
        badge: numInHead[1],
        displayText: numInHead[2].trim(),
        isDuplicateTitle: false,
      };
    }
    return {
      kind: 'subheading',
      displayText: body,
      isDuplicateTitle: false,
    };
  }

  // 2. Explicit Markdown / bullet list item (`- ...`, `• ...`, `* ...`)
  const mdList = trimmed.match(/^(?:[-*•–—])\s+(.+)$/);
  if (mdList) {
    const body = mdList[1].trim();
    return {
      kind: 'list_item',
      displayText: body,
      leadInEnd: detectListLeadInEnd(body),
      isDuplicateTitle: false,
    };
  }

  // 3. Explicit Markdown blockquote (`> ...`)
  const mdQuote = trimmed.match(/^>\s+(.+)$/);
  if (mdQuote) {
    return {
      kind: 'blockquote',
      displayText: mdQuote[1].trim(),
      isDuplicateTitle: false,
    };
  }

  // 4. Heuristic: Numbered takeaway / section subheading
  // e.g. "1. Communication and critical thinking matter more than AI skills."
  // e.g. "4. Plan for missing evidence and human handoffs"
  const numSub = trimmed.match(/^(\d{1,2})[\.\)]\s+(.+)$/);
  if (numSub && trimmed.length <= 135) {
    const body = numSub[2].trim();
    const words = body.split(/\s+/).filter(Boolean);
    // Avoid misclassifying a multi-sentence numbered body paragraph as a heading
    const sentenceCount = (body.match(/[.!?](?:\s|$)/g) || []).length;
    if (words.length <= 20 && sentenceCount <= 1) {
      return {
        kind: 'numbered_subheading',
        badge: numSub[1],
        displayText: body,
        isDuplicateTitle: false,
      };
    }
  }

  // 5. Heuristic: Unpunctuated / Question / "Step one:" section subheadings in legacy plain-text articles
  const words = trimmed.split(/\s+/).filter(Boolean);
  const startsWithQuote = /^["'“‘]/.test(trimmed);
  if (!startsWithQuote && words.length >= 2 && words.length <= 15 && trimmed.length <= 115) {
    const endsWithPeriodOrComma = /[.,;:"'”’]$/.test(trimmed);
    const endsWithQuestion = /\?$/.test(trimmed);
    const isStepLabel = /^(?:step\s+(?:one|two|three|four|five|six|seven|\d+)|part\s+\d+|lesson\s+\d+|takeaway\s+\d+)\s*:/i.test(
      trimmed
    );
    const endsWithDash = /[\u2013\u2014-]$/.test(trimmed); // Poetry fragment, not a heading

    if (isStepLabel) {
      return {
        kind: 'subheading',
        displayText: trimmed,
        isDuplicateTitle: false,
      };
    }
    if (!endsWithPeriodOrComma && !endsWithDash) {
      if (endsWithQuestion && words.length <= 13) {
        return {
          kind: 'subheading',
          displayText: trimmed,
          isDuplicateTitle: false,
        };
      }
      if (!endsWithQuestion && !/[!]$/.test(trimmed) && /^[A-Z]/.test(trimmed)) {
        return {
          kind: 'subheading',
          displayText: trimmed,
          isDuplicateTitle: false,
        };
      }
    }
  }

  return {
    kind: 'body',
    displayText: trimmed,
    isDuplicateTitle: false,
  };
}

/**
 * Split full_translation cleanly on single OR double newlines (fixes merged Chinese paragraphs).
 */
export function splitFullTranslation(fullTranslation: string): string[] {
  return (fullTranslation || '')
    .split(/\r?\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Detect whether a Chinese translation paragraph represents a subheading (for styling in synced mode).
 */
export function isChineseSubheading(text: string): boolean {
  const s = text.trim();
  if (!s || s.length > 48) return false;
  if (/^\d{1,2}[\.\、\)\s]/.test(s) && s.length <= 42) return true;
  if (/^第[一二三四五六七八九十\d]+步[：:]/.test(s)) return true;
  if (s.length <= 32 && !/[。！；：”」]$/.test(s)) return true;
  if (s.length <= 34 && s.endsWith('？')) return true;
  return false;
}

function cjkCharSet(s: string): Set<string> {
  const matches = (s || '').match(/[\u4e00-\u9fff]/g);
  return new Set(matches || []);
}

function cjkOverlapSimilarity(a: string, b: string): number {
  const sa = cjkCharSet(a);
  const sb = cjkCharSet(b);
  if (sa.size === 0 || sb.size === 0) {
    return a.trim() === b.trim() ? 1 : 0;
  }
  let inter = 0;
  for (const ch of sa) {
    if (sb.has(ch)) inter += 1;
  }
  return inter / Math.max(1, Math.min(sa.size, sb.size));
}

/**
 * Strip LLM-hallucinated leading numbers (e.g. "1. 企业必须了解...") when the source English
 * block is a plain unnumbered body paragraph, and sync numbering if an English numbered
 * subheading was misnumbered by the LLM (e.g. EN "4." vs ZH "6.").
 */
function sanitizeChineseAgainstBlock(zhText: string, block: ParsedBlock): string {
  const s = zhText.trim();
  if (!s) return s;

  const zhNum = s.match(/^(\d{1,2})[\.\、\)]\s*(.+)$/);
  if (block.kind === 'body') {
    const enStartsWithNum = /^\d{1,2}[\.\)]\s+/.test(block.displayText);
    if (!enStartsWithNum && zhNum && s.length > 35) {
      return zhNum[2].trim();
    }
  } else if (block.kind === 'numbered_subheading' && block.badge && zhNum) {
    if (zhNum[1] !== block.badge) {
      return `${block.badge}. ${zhNum[2].trim()}`;
    }
  }
  return s;
}

export interface AlignedFullTextResult {
  canRowAlign: boolean;
  /** Row-aligned Chinese strings (same length as `items`) when `canRowAlign` is true. */
  alignedRows: string[];
  /** Raw split Chinese paragraphs for Strategy B (merged-paragraph dual-pane sync). */
  rawParagraphs: string[];
}

/**
 * Semantically align `full_translation` paragraphs against structured English blocks using
 * each paragraph's guaranteed-accurate `zh_text` as ground-truth anchor.
 *
 * Prevents off-by-one drift even when line counts coincidentally match, cleans hallucinated
 * body numbering, and gracefully falls back to dual-pane synced scroll for merged translations.
 */
export function alignFullTranslationRows(
  items: Array<{ block: ParsedBlock; zhText: string }>,
  fullTranslation: string
): AlignedFullTextResult {
  const rawParagraphs = splitFullTranslation(fullTranslation);
  if (items.length === 0 || rawParagraphs.length === 0) {
    return { canRowAlign: false, alignedRows: [], rawParagraphs };
  }

  // If paragraph counts differ wildly (e.g. merged-paragraph full translation), use Strategy B
  const ratio = rawParagraphs.length / items.length;
  if (ratio < 0.8 || ratio > 1.2) {
    return { canRowAlign: false, alignedRows: [], rawParagraphs };
  }

  const used = new Set<number>();
  const alignedRows: string[] = [];
  let matchedCount = 0;

  for (let i = 0; i < items.length; i++) {
    const anchorZh = (items[i].zhText || '').trim();
    let bestJ = -1;
    let bestScore = -1;

    const winStart = Math.max(0, i - 2);
    const winEnd = Math.min(rawParagraphs.length - 1, i + 2);
    for (let j = winStart; j <= winEnd; j++) {
      if (used.has(j)) continue;
      const sc = cjkOverlapSimilarity(anchorZh, rawParagraphs[j]);
      if (sc > bestScore) {
        bestScore = sc;
        bestJ = j;
      }
    }

    if (bestJ !== -1 && bestScore >= 0.38) {
      used.add(bestJ);
      matchedCount += 1;
      alignedRows.push(sanitizeChineseAgainstBlock(rawParagraphs[bestJ], items[i].block));
    } else {
      // Safe fallback to 100% accurately bound paragraph translation (never display a shifted paragraph!)
      alignedRows.push(sanitizeChineseAgainstBlock(anchorZh, items[i].block));
    }
  }

  // Require at least 65% semantic alignment across the article to use Row-Aligned mode
  const canRowAlign = matchedCount / items.length >= 0.65;
  return { canRowAlign, alignedRows, rawParagraphs };
}

/**
 * Strict dual-gate check before bolding a Chinese cell as a subheading in Row-Aligned mode:
 * both the left English block must be a heading AND the right Chinese text must look like a heading
 * (prevents accidentally bolding a multi-sentence body paragraph).
 */
export function shouldRenderChineseAsHeading(zhText: string, enIsHeading: boolean): boolean {
  if (!enIsHeading) return false;
  const s = zhText.trim();
  if (!s) return false;
  if (s.length > 68) return false;
  const sentenceEnds = (s.match(/[。！？]/g) || []).length;
  if (sentenceEnds >= 2) return false;
  return true;
}
