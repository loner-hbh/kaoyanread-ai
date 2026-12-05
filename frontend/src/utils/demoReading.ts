import tracks from './demoAudio.json';

export interface SampleSelection {
  paragraphSeq: number;
  paragraphText: string;
  startOffset?: number;
}

function words(text: string): string[] {
  return text.toLowerCase().match(/[a-z]+(?:'[a-z]+)?/g) || [];
}

const phrases: Record<string, string> = {
  'late fees': '逾期罚款',
  'go missing': '遗失，找不到了',
  'as proof': '作为证据',
  'something else': '其他值得统计的东西',
  'come back': '回来；文中指书被还回来',
  'had come back': '此前已经还回来了',
  'the books that had come back': '那些已经还回来的书',
  'for years': '多年来',
  'a larger pool of loans': '更大的借阅总量',
  'even if': '即使',
  'on time': '按时',
  'by the deadline': '在截止日期前或当日',
  'at the expense of': '以牺牲……为代价',
};

export function translateSampleSelection(selection: SampleSelection & { text: string }, translation: string) {
  const { paragraphText, text, startOffset = 0 } = selection;
  let start = paragraphText.indexOf(text, startOffset);
  if (start < 0) start = paragraphText.indexOf(text);
  if (start < 0) return null;
  const end = start + text.length;
  const chinese = translation.match(/[^。！？]+[。！？]?/g) || [];
  const sentences = Array.from(paragraphText.matchAll(/[^.!?]+[.!?]?/g))
    .flatMap((sentence, i) => {
      const left = sentence.index + sentence[0].length - sentence[0].trimStart().length;
      const right = sentence.index + sentence[0].length;
      return left < end && right > start && chinese[i] ? [chinese[i]] : [];
    });
  return { phrase: phrases[words(text).join(' ')], sentences };
}

export function sampleAudioUrl(text: string, accent: 'en-US' | 'en-GB', selection?: SampleSelection) {
  const selected = words(text);
  if (!selected.length) return null;
  for (const [seq, track] of tracks.entries()) {
    if (selection && selection.paragraphSeq !== seq) continue;
    const preferred = selection?.startOffset === undefined ? -1
      : words(selection.paragraphText.slice(0, selection.startOffset)).length;
    const matches = (i: number) => selected.every((word, j) => track.words[i + j] === word);
    const first = preferred >= 0 && matches(preferred) ? preferred : track.words.findIndex((_, i) => matches(i));
    if (first < 0) continue;
    const url = `/demo-audio/${accent}-${seq}.wav`;
    if (selected.length === track.words.length) return url;
    const times = track[accent];
    return `${url}#t=${times[first] / 1000},${times[first + selected.length] / 1000}`;
  }
  return null;
}
