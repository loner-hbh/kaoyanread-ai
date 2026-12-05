import { sampleReader } from '../portable';
import { sampleAudioUrl, type SampleSelection } from './demoReading';
/**
 * Dual-Engine Cross-Platform Bulletproof TTS Engine
 *
 * Engine A — Cloud Standard MP3 Stream (`/api/tts` + HTML5 `<audio>`):
 *   - Works 100% identically on Windows Edge (even when OneCore has 0 local English voices and
 *     Microsoft Online voices are blocked by VPN/proxy), Chrome, Safari, iPadOS & iOS.
 *   - Supports true US (`en-US`) & UK (`en-GB`) pronunciation, live speed change (`playbackRate`),
 *     exact-millisecond pause/resume, next-sentence prefetching, and LRU Blob caching.
 *
 * Engine B — Native Browser Web Speech API:
 *   - Zero-latency local Apple Enhanced/Siri voices on iOS/iPadOS/macOS and working desktop voices.
 *   - Hardened against Chromium `cancel()+speak()` races (70ms cooldown), V8 GC (#509488),
 *     stuck `paused` state, and silent remote hangs (2.2s watchdog + automatic fallback to Cloud MP3).
 *
 * Word / Short-Phrase Pronunciation:
 *   - Tries real-human dictionary MP3 (`dictvoice`, US/UK) first, seamlessly falling back to
 *     Cloud MP3 (`/api/tts`) or Web Speech if offline/blocked.
 */

export type AccentMode = 'en-US' | 'en-GB';
export type SpeechRate = 0.75 | 0.9 | 1.0 | 1.15 | 1.25;
export type VoiceProvider = 'local' | 'microsoft_online' | 'google_online' | 'remote_other';
export type EngineMode = 'auto' | 'cloud_mp3' | 'webspeech';
export type ActiveEngine = 'cloud_mp3' | 'webspeech';

export interface TTSParagraph {
  seq_no: number;
  en_text: string;
}

export interface VoiceOption {
  voiceURI: string;
  name: string;
  lang: string;
  localService: boolean;
  provider: VoiceProvider;
  failed: boolean;
}

export interface TTSState {
  supported: boolean;
  isActive: boolean; // Player bar visible (playing or paused on an article)
  isPlaying: boolean;
  isPaused: boolean;
  isBuffering: boolean;
  activeParaSeq: number | null;
  totalParas: number;
  accent: AccentMode;
  rate: SpeechRate;
  loopParagraph: boolean;
  engineMode: EngineMode;
  activeEngine: ActiveEngine;
  voiceName: string;
  voiceURI: string | null;
  voiceIsLocal: boolean;
  preferredVoiceURI: string | null; // User-pinned Web Speech voice URI, or null = Auto
  availableVoices: VoiceOption[];
  statusNotice: string | null;
  hasRemoteFallback: boolean;
}

interface QueueChunk {
  paraSeq: number;
  text: string;
}

const ACCENT_STORAGE_KEY = 'kaoyanread_tts_accent';
const RATE_STORAGE_KEY = 'kaoyanread_tts_rate';
const ENGINE_MODE_STORAGE_KEY = 'kaoyanread_tts_engine_mode';
const VOICE_PREF_PREFIX = 'kaoyanread_tts_voice_';
const PASSCODE_STORAGE_KEY = 'kaoyanread_passcode';
const MAX_MP3_CACHE_ITEMS = 50;

function isAppleWebKitBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isIOS =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isSafari = /Safari/.test(ua) && !/Chrome|Chromium|Edg|OPR|Firefox/.test(ua);
  return isIOS || isSafari;
}

function isWindowsEdgeBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /Windows/i.test(ua) && /Edg\//i.test(ua);
}

function classifyVoiceProvider(v: SpeechSynthesisVoice): VoiceProvider {
  if (v.localService) return 'local';
  const n = (v.name || '').toLowerCase();
  if (n.includes('microsoft') || n.includes('online')) return 'microsoft_online';
  if (n.includes('google')) return 'google_online';
  return 'remote_other';
}

function loadSavedAccent(): AccentMode {
  try {
    return localStorage.getItem(ACCENT_STORAGE_KEY) === 'en-GB' ? 'en-GB' : 'en-US';
  } catch {
    return 'en-US';
  }
}

function loadSavedRate(): SpeechRate {
  try {
    const val = Number(localStorage.getItem(RATE_STORAGE_KEY));
    if (val === 0.75 || val === 0.9 || val === 1.0 || val === 1.15 || val === 1.25) return val;
  } catch {
    // ignore
  }
  return 1.0;
}

function loadSavedEngineMode(): EngineMode {
  try {
    const val = localStorage.getItem(ENGINE_MODE_STORAGE_KEY);
    if (val === 'cloud_mp3' || val === 'webspeech' || val === 'auto') return val;
  } catch {
    // ignore
  }
  return 'auto';
}

function loadSavedVoiceURI(accent: AccentMode): string | null {
  try {
    return localStorage.getItem(`${VOICE_PREF_PREFIX}${accent}`) || null;
  } catch {
    return null;
  }
}

function saveVoiceURI(accent: AccentMode, voiceURI: string | null): void {
  try {
    if (voiceURI) localStorage.setItem(`${VOICE_PREF_PREFIX}${accent}`, voiceURI);
    else localStorage.removeItem(`${VOICE_PREF_PREFIX}${accent}`);
  } catch {
    // ignore
  }
}

function hardWrapByWords(text: string, maxLen: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let buf = '';
  for (const w of words) {
    if (buf && buf.length + w.length + 1 > maxLen) {
      out.push(buf);
      buf = w;
    } else {
      buf = buf ? `${buf} ${w}` : w;
    }
  }
  if (buf) out.push(buf);
  return out;
}

/**
 * Splits paragraph into <= 180-char natural sentence/clause chunks.
 * Safe for both Google Cloud MP3 TTS (200-char API limit) and Safari/Chrome Web Speech.
 */
function splitParagraphIntoChunks(text: string, maxLen = 180): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const sentences = clean.match(/[^.!?]+[.!?]+["'”’)\]]*|[^.!?]+$/g) || [clean];
  const chunks: string[] = [];
  for (const s of sentences) {
    const trimmed = s.trim();
    if (!trimmed) continue;
    if (trimmed.length <= maxLen) {
      chunks.push(trimmed);
    } else {
      const parts = trimmed.split(/(?<=[,;:\u2014])\s+/);
      let buf = '';
      for (const part of parts) {
        if (part.length > maxLen) {
          if (buf.trim()) {
            chunks.push(buf.trim());
            buf = '';
          }
          chunks.push(...hardWrapByWords(part, maxLen));
        } else if (buf && buf.length + part.length + 1 > maxLen) {
          chunks.push(buf.trim());
          buf = part;
        } else {
          buf = buf ? `${buf} ${part}` : part;
        }
      }
      if (buf.trim()) chunks.push(buf.trim());
    }
  }
  return chunks;
}

function scoreVoice(v: SpeechSynthesisVoice, accent: AccentMode): number {
  const lang = (v.lang || '').replace('_', '-').toLowerCase();
  const target = accent.toLowerCase();
  const name = (v.name || '').toLowerCase();

  let score = 0;
  if (lang === target) score += 100;
  else if (lang.startsWith('en')) score += 30;
  else return -1;

  if (v.localService) score += 35;
  if (name.includes('enhanced') || name.includes('premium') || name.includes('siri')) score += 60;
  if (name.includes('natural') || name.includes('neural')) score += 55;

  if (accent === 'en-US') {
    if (
      name.includes('aria') ||
      name.includes('jenny') ||
      name.includes('samantha') ||
      name.includes('ava')
    ) {
      score += 25;
    }
    if (name.includes('google us english')) score += 40;
  } else {
    if (
      name.includes('sonia') ||
      name.includes('libby') ||
      name.includes('daniel') ||
      name.includes('serena') ||
      name.includes('martha')
    ) {
      score += 25;
    }
    if (name.includes('google uk english')) score += 40;
  }

  return score;
}

function isShortDictionaryPhrase(text: string): string | null {
  const normalized = text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '');
  if (!normalized || normalized.length > 55) return null;
  if (!/^[A-Za-z0-9\s'-]+$/.test(normalized)) return null;
  const wordCount = normalized.split(/\s+/).filter(Boolean).length;
  if (wordCount < 1 || wordCount > 5) return null;
  return normalized;
}

class KaoyanTTSEngine {
  private webSpeechSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;
  private audioSupported = typeof window !== 'undefined' && typeof Audio !== 'undefined';
  private supported = this.webSpeechSupported || this.audioSupported;
  private isAppleWebKit = isAppleWebKitBrowser();
  private isWindowsEdge = isWindowsEdgeBrowser();

  private voices: SpeechSynthesisVoice[] = [];
  private listeners = new Set<(state: TTSState) => void>();

  private queue: QueueChunk[] = [];
  private cursor = 0;
  private totalParas = 0;
  private isActive = false;
  private isPlaying = false;
  private isPaused = false;
  private isBuffering = false;
  private loopParagraph = false;
  private accent: AccentMode = loadSavedAccent();
  private rate: SpeechRate = loadSavedRate();
  private engineMode: EngineMode = loadSavedEngineMode();
  private autoSwitchedToCloud = false;

  private preferredVoices: Record<AccentMode, string | null> = {
    'en-US': loadSavedVoiceURI('en-US'),
    'en-GB': loadSavedVoiceURI('en-GB'),
  };

  // Runtime health / circuit breaker tracking
  private failedVoiceURIs = new Set<string>();
  private failedRemoteProviders = new Set<VoiceProvider>();
  private statusNotice: string | null = null;
  private activeVoice: SpeechSynthesisVoice | null = null;

  // Strong references, timers & audio elements
  private runToken = 0;
  private snippetToken = 0;
  private currentUtterance: SpeechSynthesisUtterance | null = null;
  private speakDelayTimer: number | null = null;
  private watchdogTimer: number | null = null;
  private lastCancelAt = 0;

  // Reusable audio element for continuous article/paragraph Cloud MP3 playback
  private articleAudio: HTMLAudioElement | null = null;
  private articleAudioChunkKey: string | null = null;

  // Separate audio element for word/phrase/snippet playback
  private snippetAudio: HTMLAudioElement | null = null;
  private audioFallbackTimer: number | null = null;

  // LRU cache of fetched `/api/tts` MP3 Blob URLs + in-flight deduplication
  private mp3Cache = new Map<string, string>();
  private inflightMp3 = new Map<string, Promise<string>>();

  constructor() {
    if (this.webSpeechSupported) {
      const refreshVoices = () => {
        const list = window.speechSynthesis.getVoices() || [];
        if (list.length > 0) {
          this.voices = list;
          this.emit();
        }
      };
      refreshVoices();
      window.speechSynthesis.addEventListener?.('voiceschanged', refreshVoices);
      window.setTimeout(refreshVoices, 400);
    }
  }

  private ensureVoicesLoaded(): SpeechSynthesisVoice[] {
    if (!this.webSpeechSupported) return [];
    if (this.voices.length === 0) {
      this.voices = window.speechSynthesis.getVoices() || [];
    }
    return this.voices;
  }

  private hasLocalEnglishVoice(): boolean {
    const all = this.ensureVoicesLoaded();
    return all.some(
      (v) =>
        v.localService &&
        (v.lang || '').replace('_', '-').toLowerCase().startsWith('en') &&
        !this.failedVoiceURIs.has(v.voiceURI)
    );
  }

  /** Determine which engine should handle article/sentence playback right now. */
  private resolveActiveEngine(): ActiveEngine {
    if (sampleReader) return 'cloud_mp3';
    if (this.engineMode === 'cloud_mp3') return 'cloud_mp3';
    if (this.engineMode === 'webspeech') {
      // Even in manual webspeech mode, if browser has zero speechSynthesis, fall back to cloud
      return this.webSpeechSupported ? 'webspeech' : 'cloud_mp3';
    }
    // Auto mode:
    if (!this.webSpeechSupported || this.autoSwitchedToCloud) return 'cloud_mp3';
    // On Windows Edge with 0 local OneCore English voices (Chinese Windows default),
    // go straight to Cloud MP3 so playback starts instantaneously without a 2.2s silent stall!
    if (this.isWindowsEdge && !this.hasLocalEnglishVoice() && !this.preferredVoices[this.accent]) {
      return 'cloud_mp3';
    }
    // If all healthy Web Speech candidates have been exhausted, use Cloud MP3
    if (this.getCandidateVoices(this.accent).length === 0) {
      return 'cloud_mp3';
    }
    return 'webspeech';
  }

  private safeCancelWebSpeech(): void {
    if (!this.webSpeechSupported) return;
    try {
      window.speechSynthesis.cancel();
      this.lastCancelAt = Date.now();
    } catch {
      // ignore
    }
  }

  private clearTimers(): void {
    if (this.speakDelayTimer !== null) {
      window.clearTimeout(this.speakDelayTimer);
      this.speakDelayTimer = null;
    }
    if (this.watchdogTimer !== null) {
      window.clearTimeout(this.watchdogTimer);
      this.watchdogTimer = null;
    }
  }

  private stopSnippetAudio(): void {
    if (this.audioFallbackTimer !== null) {
      window.clearTimeout(this.audioFallbackTimer);
      this.audioFallbackTimer = null;
    }
    if (this.snippetAudio) {
      try {
        this.snippetAudio.onplaying = null;
        this.snippetAudio.onended = null;
        this.snippetAudio.onerror = null;
        this.snippetAudio.pause();
        this.snippetAudio.removeAttribute('src');
        this.snippetAudio.load();
      } catch {
        // ignore
      }
      this.snippetAudio = null;
    }
  }

  private pauseArticleAudio(clearSource = false): void {
    if (!this.articleAudio) return;
    try {
      this.articleAudio.pause();
      if (clearSource) {
        this.articleAudio.onended = null;
        this.articleAudio.onerror = null;
        this.articleAudio.onplaying = null;
        this.articleAudio.removeAttribute('src');
        this.articleAudio.load();
        this.articleAudioChunkKey = null;
      }
    } catch {
      // ignore
    }
  }

  private ensureArticleAudio(): HTMLAudioElement {
    if (!this.articleAudio) {
      this.articleAudio = new Audio();
      this.articleAudio.preload = 'auto';
    }
    return this.articleAudio;
  }

  /** Fetch (or retrieve from LRU cache) a Cloud MP3 Blob URL from `/api/tts`. */
  private fetchCloudMp3Url(text: string, accent: AccentMode): Promise<string> {
    if (sampleReader) {
      const url = sampleAudioUrl(text, accent);
      return url ? Promise.resolve(url) : Promise.reject(new Error('未找到随刊录音'));
    }
    const clean = text.replace(/\s+/g, ' ').trim();
    const key = `${accent}::${clean}`;

    const cached = this.mp3Cache.get(key);
    if (cached) {
      // Refresh LRU recency
      this.mp3Cache.delete(key);
      this.mp3Cache.set(key, cached);
      return Promise.resolve(cached);
    }

    const existing = this.inflightMp3.get(key);
    if (existing) return existing;

    const promise = (async () => {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      try {
        const passcode = localStorage.getItem(PASSCODE_STORAGE_KEY);
        if (passcode) headers['X-Access-Passcode'] = passcode;
      } catch {
        // ignore
      }

      const resp = await fetch('/api/tts', {
        method: 'POST',
        headers,
        body: JSON.stringify({ text: clean, accent }),
      });
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`);
      }
      const blob = await resp.blob();
      if (blob.size < 256) {
        throw new Error('空音频响应');
      }
      const url = URL.createObjectURL(blob);

      // Evict oldest Blob URL if cache exceeds cap
      if (this.mp3Cache.size >= MAX_MP3_CACHE_ITEMS) {
        const oldestKey = this.mp3Cache.keys().next().value;
        if (oldestKey) {
          const oldestUrl = this.mp3Cache.get(oldestKey);
          this.mp3Cache.delete(oldestKey);
          if (oldestUrl) URL.revokeObjectURL(oldestUrl);
        }
      }
      this.mp3Cache.set(key, url);
      return url;
    })().finally(() => {
      this.inflightMp3.delete(key);
    });

    this.inflightMp3.set(key, promise);
    return promise;
  }

  private prefetchNextCloudChunk(): void {
    if (sampleReader) return;
    const cur = this.queue[this.cursor];
    if (!cur) return;
    let nextIdx = this.cursor + 1;
    if (this.loopParagraph) {
      const nextChunk = this.queue[nextIdx];
      if (!nextChunk || nextChunk.paraSeq !== cur.paraSeq) {
        nextIdx = this.queue.findIndex((c) => c.paraSeq === cur.paraSeq);
      }
    }
    const target = this.queue[nextIdx];
    if (target) {
      this.fetchCloudMp3Url(target.text, this.accent).catch(() => {
        // Silent prefetch failure will be handled on actual playback
      });
    }
  }

  /**
   * Build an ordered fallback list of healthy Web Speech English voices.
   * Returns empty array if no healthy English voice exists.
   */
  private getCandidateVoices(accent: AccentMode): SpeechSynthesisVoice[] {
    const all = this.ensureVoicesLoaded();
    const pinnedURI = this.preferredVoices[accent];

    const healthy: Array<{ voice: SpeechSynthesisVoice; score: number }> = [];
    let pinnedVoice: SpeechSynthesisVoice | null = null;

    for (const v of all) {
      const s = scoreVoice(v, accent);
      if (s < 0) continue;

      const provider = classifyVoiceProvider(v);
      const isFailed =
        this.failedVoiceURIs.has(v.voiceURI) ||
        (provider !== 'local' && this.failedRemoteProviders.has(provider));

      if (pinnedURI && v.voiceURI === pinnedURI && !isFailed) {
        pinnedVoice = v;
        continue;
      }
      if (!isFailed) {
        healthy.push({ voice: v, score: s });
      }
    }

    healthy.sort((a, b) => b.score - a.score);
    const result: SpeechSynthesisVoice[] = [];
    if (pinnedVoice) result.push(pinnedVoice);
    for (const item of healthy) result.push(item.voice);
    return result;
  }

  private getAvailableVoiceOptions(accent: AccentMode): VoiceOption[] {
    const all = this.ensureVoicesLoaded();
    const scored: Array<{ opt: VoiceOption; score: number }> = [];
    for (const v of all) {
      const s = scoreVoice(v, accent);
      if (s < 0) continue;
      const provider = classifyVoiceProvider(v);
      const failed =
        this.failedVoiceURIs.has(v.voiceURI) ||
        (provider !== 'local' && this.failedRemoteProviders.has(provider));
      scored.push({
        opt: {
          voiceURI: v.voiceURI,
          name: v.name,
          lang: (v.lang || '').replace('_', '-'),
          localService: v.localService,
          provider,
          failed,
        },
        score: s,
      });
    }
    scored.sort((a, b) => {
      if (a.opt.failed !== b.opt.failed) return a.opt.failed ? 1 : -1;
      return b.score - a.score;
    });
    return scored.map((x) => x.opt);
  }

  private markVoiceFailed(voice: SpeechSynthesisVoice | null, reason: string): void {
    if (!voice) return;
    this.failedVoiceURIs.add(voice.voiceURI);
    const provider = classifyVoiceProvider(voice);
    if (provider !== 'local') {
      this.failedRemoteProviders.add(provider);
    }

    const nextVoice = this.getCandidateVoices(this.accent)[0] || null;
    if (nextVoice) {
      this.statusNotice = `在线音色无响应（${reason}），已切换本机语音 ${nextVoice.name}`;
    } else {
      this.autoSwitchedToCloud = true;
      this.statusNotice = `浏览器语音无响应（${reason}），已自动切换至云端标准 MP3 引擎`;
    }
  }

  getState(): TTSState {
    const curChunk = this.queue[this.cursor];
    const activeEngine = this.resolveActiveEngine();
    const primaryVoice =
      activeEngine === 'webspeech'
        ? this.activeVoice || this.getCandidateVoices(this.accent)[0] || null
        : null;

    const voiceName = sampleReader ? (this.accent === 'en-GB' ? '随刊英音录音' : '随刊美音录音') :
      activeEngine === 'cloud_mp3'
        ? this.accent === 'en-GB'
          ? '云端标准英音 MP3'
          : '云端标准美音 MP3'
        : primaryVoice?.name || (this.accent === 'en-US' ? '系统默认美音' : '系统默认英音');

    return {
      supported: this.supported,
      isActive: this.isActive,
      isPlaying: this.isPlaying,
      isPaused: this.isPaused,
      isBuffering: this.isBuffering,
      activeParaSeq: this.isActive && curChunk ? curChunk.paraSeq : null,
      totalParas: this.totalParas,
      accent: this.accent,
      rate: this.rate,
      loopParagraph: this.loopParagraph,
      engineMode: this.engineMode,
      activeEngine,
      voiceName,
      voiceURI: activeEngine === 'webspeech' ? primaryVoice?.voiceURI || null : null,
      voiceIsLocal: activeEngine === 'webspeech' ? Boolean(primaryVoice?.localService) : false,
      preferredVoiceURI: this.preferredVoices[this.accent],
      availableVoices: this.getAvailableVoiceOptions(this.accent),
      statusNotice: this.statusNotice,
      hasRemoteFallback: this.failedRemoteProviders.size > 0 || this.autoSwitchedToCloud,
    };
  }

  subscribe(fn: (state: TTSState) => void): () => void {
    this.listeners.add(fn);
    fn(this.getState());
    return () => {
      this.listeners.delete(fn);
    };
  }

  private emit(): void {
    const snap = this.getState();
    this.listeners.forEach((fn) => fn(snap));
  }

  /**
   * Low-level safe Web Speech launcher (prevents Chromium cancel+speak race & V8 GC).
   */
  private dispatchUtterance(
    utt: SpeechSynthesisUtterance,
    myToken: number,
    isSnippet: boolean,
    fromNaturalEnd: boolean,
    onDispatched: () => void
  ): void {
    const synth = window.speechSynthesis;
    this.currentUtterance = utt;

    const shouldCancel = !fromNaturalEnd && (synth.speaking || synth.pending);

    const invokeSpeak = () => {
      const currentToken = isSnippet ? this.snippetToken : this.runToken;
      if (myToken !== currentToken) return;
      try {
        if (synth.paused) {
          synth.resume();
        }
        synth.speak(utt);
        onDispatched();
      } catch {
        utt.onerror?.({ error: 'synthesis-failed' } as SpeechSynthesisErrorEvent);
      }
    };

    if (shouldCancel) {
      this.safeCancelWebSpeech();
    }

    const sinceCancel = Date.now() - this.lastCancelAt;
    if (!this.isAppleWebKit && sinceCancel < 70) {
      this.speakDelayTimer = window.setTimeout(invokeSpeak, Math.max(20, 70 - sinceCancel));
    } else {
      invokeSpeak();
    }
  }

  /**
   * Instantly pronounce a word, short phrase, selected sentence, or AI model summary.
   */
  speakSnippet(text: string, accentOverride?: AccentMode, selection?: SampleSelection): void {
    const clean = text.replace(/\s+/g, ' ').trim();
    if (!clean) return;

    if (this.isPlaying) {
      this.pause();
    } else {
      this.runToken += 1;
      this.clearTimers();
      this.stopSnippetAudio();
      if (this.webSpeechSupported && (window.speechSynthesis.speaking || window.speechSynthesis.pending)) {
        this.safeCancelWebSpeech();
      }
    }

    const useAccent = accentOverride || this.accent;
    this.snippetToken += 1;
    const mySnippetToken = this.snippetToken;

    if (sampleReader) {
      this.stopSnippetAudio();
      const url = sampleAudioUrl(clean, useAccent, selection);
      if (!url) return;
      const audio = new Audio(url);
      this.snippetAudio = audio;
      audio.playbackRate = this.rate;
      audio.play().catch(() => {
        if (mySnippetToken === this.snippetToken) {
          this.statusNotice = '随刊录音播放失败，请重新点击朗读。';
          this.emit();
        }
      });
      return;
    }
    // 1. Short words & phrases (<= 5 words): Real-human dictionary MP3 first!
    const shortPhrase = isShortDictionaryPhrase(clean);
    if (shortPhrase && this.audioSupported) {
      const typeParam = useAccent === 'en-GB' ? 1 : 2;
      const audioUrl = `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(shortPhrase)}&type=${typeParam}`;
      const audio = new Audio(audioUrl);
      audio.preload = 'auto';
      audio.playbackRate = shortPhrase.includes(' ') ? this.rate : Math.min(1.0, this.rate);
      this.snippetAudio = audio;

      let settled = false;
      const fallbackNext = () => {
        if (settled || mySnippetToken !== this.snippetToken) return;
        settled = true;
        this.stopSnippetAudio();
        if (this.resolveActiveEngine() === 'cloud_mp3') {
          this.speakSnippetViaCloudMp3(clean, useAccent, mySnippetToken);
        } else {
          this.speakSnippetViaWebSpeech(clean, useAccent, mySnippetToken);
        }
      };

      this.audioFallbackTimer = window.setTimeout(fallbackNext, 2200);
      audio.onplaying = () => {
        if (mySnippetToken !== this.snippetToken) {
          this.stopSnippetAudio();
          return;
        }
        settled = true;
        if (this.audioFallbackTimer !== null) {
          window.clearTimeout(this.audioFallbackTimer);
          this.audioFallbackTimer = null;
        }
      };
      audio.onended = () => {
        if (this.snippetAudio === audio) this.stopSnippetAudio();
      };
      audio.onerror = fallbackNext;

      const p = audio.play();
      if (p && typeof p.catch === 'function') p.catch(fallbackNext);
      return;
    }

    // 2. Longer phrases, sentences, or model summaries: follow active engine
    if (this.resolveActiveEngine() === 'cloud_mp3') {
      this.speakSnippetViaCloudMp3(clean, useAccent, mySnippetToken);
    } else {
      this.speakSnippetViaWebSpeech(clean, useAccent, mySnippetToken);
    }
  }

  private speakSnippetViaCloudMp3(
    text: string,
    accent: AccentMode,
    mySnippetToken: number
  ): void {
    const chunks = splitParagraphIntoChunks(text, 180);
    if (chunks.length === 0) return;

    const playPiece = async (idx: number) => {
      if (mySnippetToken !== this.snippetToken) return;
      const piece = chunks[idx];
      if (!piece) return;

      // Prefetch next chunk while playing current
      if (idx + 1 < chunks.length) {
        this.fetchCloudMp3Url(chunks[idx + 1], accent).catch(() => {});
      }

      try {
        const blobUrl = await this.fetchCloudMp3Url(piece, accent);
        if (mySnippetToken !== this.snippetToken) return;

        this.stopSnippetAudio();
        const audio = new Audio(blobUrl);
        audio.playbackRate = this.rate;
        this.snippetAudio = audio;

        audio.onended = () => {
          if (mySnippetToken !== this.snippetToken) return;
          if (idx + 1 < chunks.length) {
            void playPiece(idx + 1);
          } else {
            this.stopSnippetAudio();
          }
        };
        audio.onerror = () => {
          if (mySnippetToken === this.snippetToken) {
            this.stopSnippetAudio();
          }
        };
        await audio.play();
      } catch {
        // If cloud MP3 fails (e.g. offline), try Web Speech as final fallback
        if (mySnippetToken === this.snippetToken && this.webSpeechSupported) {
          this.speakSnippetViaWebSpeech(chunks.slice(idx).join(' '), accent, mySnippetToken);
        }
      }
    };

    void playPiece(0);
  }

  private speakSnippetViaWebSpeech(
    text: string,
    accent: AccentMode,
    mySnippetToken: number
  ): void {
    if (!this.webSpeechSupported) {
      this.speakSnippetViaCloudMp3(text, accent, mySnippetToken);
      return;
    }
    const chunks = splitParagraphIntoChunks(text, 180);
    if (chunks.length === 0) return;

    const speakPiece = (pieceIdx: number, fromNaturalEnd: boolean) => {
      if (mySnippetToken !== this.snippetToken) return;
      const piece = chunks[pieceIdx];
      if (!piece) return;

      const candidates = this.getCandidateVoices(accent);
      const voice = candidates[0] ?? null;
      if (!voice) {
        this.speakSnippetViaCloudMp3(chunks.slice(pieceIdx).join(' '), accent, mySnippetToken);
        return;
      }

      const utt = new SpeechSynthesisUtterance(piece);
      utt.lang = voice.lang.replace('_', '-');
      utt.voice = voice;
      utt.rate = piece.includes(' ') ? this.rate : Math.min(1.0, this.rate);

      let started = false;
      let failedHandled = false;

      const tryFallback = (reason: string) => {
        if (failedHandled || mySnippetToken !== this.snippetToken) return;
        failedHandled = true;
        this.clearTimers();
        this.markVoiceFailed(voice, reason);
        this.emit();
        this.safeCancelWebSpeech();
        if (this.getCandidateVoices(accent).length > 0) {
          speakPiece(pieceIdx, false);
        } else {
          this.speakSnippetViaCloudMp3(chunks.slice(pieceIdx).join(' '), accent, mySnippetToken);
        }
      };

      utt.onstart = () => {
        started = true;
        if (this.watchdogTimer !== null) {
          window.clearTimeout(this.watchdogTimer);
          this.watchdogTimer = null;
        }
      };

      utt.onend = () => {
        this.clearTimers();
        if (mySnippetToken !== this.snippetToken) return;
        if (pieceIdx + 1 < chunks.length) {
          speakPiece(pieceIdx + 1, true);
        }
      };

      utt.onerror = (ev) => {
        if (mySnippetToken !== this.snippetToken) return;
        const errCode = ev?.error || 'error';
        if (errCode === 'interrupted' || errCode === 'canceled') return;
        tryFallback(errCode);
      };

      this.dispatchUtterance(utt, mySnippetToken, true, fromNaturalEnd, () => {
        const timeoutMs = !voice.localService ? 2200 : 3200;
        this.watchdogTimer = window.setTimeout(() => {
          if (!started && mySnippetToken === this.snippetToken) {
            tryFallback('启动超时');
          }
        }, timeoutMs);
      });
    };

    speakPiece(0, false);
  }

  /** Start reading an article from `startParaSeq` (or a single paragraph in loop mode). */
  playArticle(paragraphs: TTSParagraph[], startParaSeq = 0, loopSingle = false): void {
    if (!this.supported || paragraphs.length === 0) return;

    this.stopSnippetAudio();
    this.snippetToken += 1;

    const chunks: QueueChunk[] = [];
    for (const p of paragraphs) {
      for (const piece of (sampleReader ? [p.en_text] : splitParagraphIntoChunks(p.en_text, 180))) {
        chunks.push({ paraSeq: p.seq_no, text: piece });
      }
    }
    if (chunks.length === 0) return;

    this.queue = chunks;
    this.totalParas = paragraphs.length;
    this.loopParagraph = loopSingle;

    const startIdx = chunks.findIndex((c) => c.paraSeq >= startParaSeq);
    this.cursor = startIdx >= 0 ? startIdx : 0;
    this.isActive = true;
    this.isPlaying = true;
    this.isPaused = false;
    this.articleAudioChunkKey = null;

    // Pre-create reusable <audio> element synchronously inside user click gesture
    if (this.audioSupported) {
      this.ensureArticleAudio();
    }

    this.speakCurrentChunk(false, 0);
  }

  private advanceToNextChunk(fromNaturalEnd: boolean): void {
    const cur = this.queue[this.cursor];
    if (!cur) {
      this.stop();
      return;
    }

    const nextIdx = this.cursor + 1;
    const nextChunk = this.queue[nextIdx];

    if (this.loopParagraph) {
      if (nextChunk && nextChunk.paraSeq === cur.paraSeq) {
        this.cursor = nextIdx;
      } else {
        const firstOfPara = this.queue.findIndex((c) => c.paraSeq === cur.paraSeq);
        this.cursor = firstOfPara >= 0 ? firstOfPara : 0;
      }
      this.speakCurrentChunk(fromNaturalEnd, 0);
      return;
    }

    if (nextIdx < this.queue.length) {
      this.cursor = nextIdx;
      this.speakCurrentChunk(fromNaturalEnd, 0);
    } else {
      this.isPlaying = false;
      this.isPaused = false;
      this.isBuffering = false;
      this.isActive = false;
      this.cursor = 0;
      this.articleAudioChunkKey = null;
      this.emit();
    }
  }

  private speakCurrentChunk(fromNaturalEnd = false, fallbackDepth = 0): void {
    if (!this.supported) return;
    this.runToken += 1;
    const myToken = this.runToken;
    this.clearTimers();

    const chunk = this.queue[this.cursor];
    if (!chunk) {
      this.stop();
      return;
    }

    const engine = this.resolveActiveEngine();
    if (engine === 'cloud_mp3') {
      this.speakChunkViaCloudMp3(chunk, myToken);
    } else {
      this.speakChunkViaWebSpeech(chunk, myToken, fromNaturalEnd, fallbackDepth);
    }
  }

  private speakChunkViaCloudMp3(chunk: QueueChunk, myToken: number): void {
    this.safeCancelWebSpeech();
    this.activeVoice = null;
    this.isBuffering = true;
    this.emit();

    const audio = this.ensureArticleAudio();
    const chunkKey = `${this.cursor}::${this.accent}::${chunk.text}`;

    // Start prefetching next sentence in parallel
    this.prefetchNextCloudChunk();

    this.fetchCloudMp3Url(chunk.text, this.accent)
      .then((blobUrl) => {
        if (myToken !== this.runToken || !this.isPlaying) return;

        audio.onplaying = () => {
          if (myToken !== this.runToken) return;
          this.isBuffering = false;
          this.emit();
        };

        audio.onended = () => {
          if (myToken !== this.runToken || !this.isPlaying) return;
          this.articleAudioChunkKey = null;
          this.advanceToNextChunk(true);
        };

        audio.onerror = () => {
          if (myToken !== this.runToken || !this.isPlaying) return;
          this.isBuffering = false;
          this.statusNotice = '云端 MP3 播放异常，请检查网络或点击音色图标切换';
          this.isPlaying = false;
          this.isPaused = true;
          this.emit();
        };

        audio.src = blobUrl;
        audio.playbackRate = this.rate;
        this.articleAudioChunkKey = chunkKey;

        const playPromise = audio.play();
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch((err) => {
            if (myToken !== this.runToken || !this.isPlaying) return;
            this.isBuffering = false;
            this.statusNotice = `浏览器拦截了自动播放（${err?.name || '请重试'}），请再点一次播放键`;
            this.isPlaying = false;
            this.isPaused = true;
            this.emit();
          });
        }
      })
      .catch((err) => {
        if (myToken !== this.runToken || !this.isPlaying) return;
        this.isBuffering = false;

        // If user is offline and local Web Speech exists, fall back gracefully
        if (this.webSpeechSupported && this.hasLocalEnglishVoice() && this.engineMode !== 'cloud_mp3') {
          this.autoSwitchedToCloud = false;
          this.statusNotice = `云端音频暂不可用（${err instanceof Error ? err.message : '网络异常'}），已切回本机语音`;
          this.speakChunkViaWebSpeech(chunk, myToken, false, 0);
          return;
        }

        this.statusNotice = `云端音频加载失败（${err instanceof Error ? err.message : '网络异常'}），请稍后重试`;
        this.isPlaying = false;
        this.isPaused = true;
        this.emit();
      });
  }

  private speakChunkViaWebSpeech(
    chunk: QueueChunk,
    myToken: number,
    fromNaturalEnd: boolean,
    fallbackDepth: number
  ): void {
    this.pauseArticleAudio(true);
    this.isBuffering = false;

    const candidates = this.getCandidateVoices(this.accent);
    const voice = candidates[0] ?? null;
    if (!voice) {
      // Zero healthy English Web Speech voices left -> seamlessly jump to Cloud MP3!
      this.autoSwitchedToCloud = true;
      this.statusNotice = '当前浏览器无可用英文语音，已自动切换至云端标准 MP3 引擎';
      this.speakChunkViaCloudMp3(chunk, myToken);
      return;
    }

    this.activeVoice = voice;

    const utt = new SpeechSynthesisUtterance(chunk.text);
    utt.lang = voice.lang.replace('_', '-');
    utt.voice = voice;
    utt.rate = this.rate;

    let started = false;
    let fallbackTriggered = false;

    const handleFailure = (reason: string) => {
      if (fallbackTriggered || myToken !== this.runToken || !this.isPlaying) return;
      fallbackTriggered = true;
      this.clearTimers();

      if (fallbackDepth < 4) {
        this.markVoiceFailed(voice, reason);
        this.emit();
        this.safeCancelWebSpeech();
        this.speakCurrentChunk(false, fallbackDepth + 1);
        return;
      }

      // Final fallback to Cloud MP3
      this.autoSwitchedToCloud = true;
      this.statusNotice = `浏览器语音无响应（${reason}），已自动切换至云端标准 MP3 引擎`;
      this.speakChunkViaCloudMp3(chunk, myToken);
    };

    utt.onstart = () => {
      if (myToken !== this.runToken) return;
      started = true;
      if (this.watchdogTimer !== null) {
        window.clearTimeout(this.watchdogTimer);
        this.watchdogTimer = null;
      }
    };

    utt.onend = () => {
      if (myToken !== this.runToken || !this.isPlaying) return;
      this.clearTimers();
      this.advanceToNextChunk(true);
    };

    utt.onerror = (ev) => {
      if (myToken !== this.runToken) return;
      const errCode = ev?.error || 'synthesis-failed';
      if ((errCode === 'interrupted' || errCode === 'canceled') && !this.isPlaying) return;
      handleFailure(errCode);
    };

    this.emit();

    this.dispatchUtterance(utt, myToken, false, fromNaturalEnd, () => {
      const isRemote = !voice.localService;
      const timeoutMs = isRemote ? 2200 : 3200;
      this.watchdogTimer = window.setTimeout(() => {
        if (!started && myToken === this.runToken && this.isPlaying) {
          handleFailure(isRemote ? '在线语音超时' : '启动超时');
        }
      }, timeoutMs);
    });
  }

  /** Switch between Auto, Cloud MP3, and Browser Web Speech engines. */
  setEngineMode(mode: EngineMode): void {
    this.engineMode = mode;
    if (mode === 'webspeech') {
      this.autoSwitchedToCloud = false;
    }
    this.statusNotice = null;
    try {
      localStorage.setItem(ENGINE_MODE_STORAGE_KEY, mode);
    } catch {
      // ignore
    }

    if (this.isPlaying) {
      this.articleAudioChunkKey = null;
      this.speakCurrentChunk(false, 0);
    } else {
      this.emit();
    }
  }

  /** Manually select a Web Speech voice for the current accent (pass null for smart auto-selection). */
  selectVoice(voiceURI: string | null): void {
    this.preferredVoices[this.accent] = voiceURI;
    saveVoiceURI(this.accent, voiceURI);

    if (voiceURI) {
      this.engineMode = 'webspeech';
      this.autoSwitchedToCloud = false;
      try {
        localStorage.setItem(ENGINE_MODE_STORAGE_KEY, 'webspeech');
      } catch {
        // ignore
      }
      this.failedVoiceURIs.delete(voiceURI);
      const target = this.ensureVoicesLoaded().find((v) => v.voiceURI === voiceURI);
      if (target) {
        const provider = classifyVoiceProvider(target);
        if (provider !== 'local') {
          this.failedRemoteProviders.delete(provider);
        }
      }
    } else {
      this.engineMode = 'auto';
      try {
        localStorage.setItem(ENGINE_MODE_STORAGE_KEY, 'auto');
      } catch {
        // ignore
      }
    }

    this.statusNotice = null;
    this.activeVoice = this.getCandidateVoices(this.accent)[0] ?? null;

    if (this.isPlaying) {
      this.articleAudioChunkKey = null;
      this.speakCurrentChunk(false, 0);
    } else {
      this.emit();
    }
  }

  /** Speak a short live test sentence via the currently active engine. */
  testCurrentVoice(): void {
    if (!this.supported) return;
    if (this.isPlaying) {
      this.pause();
    }
    this.snippetToken += 1;
    const sample =
      this.accent === 'en-GB'
        ? 'British English voice is ready for your reading practice.'
        : 'American English voice is ready for your reading practice.';
    if (this.resolveActiveEngine() === 'cloud_mp3') {
      this.speakSnippetViaCloudMp3(sample, this.accent, this.snippetToken);
    } else {
      this.speakSnippetViaWebSpeech(sample, this.accent, this.snippetToken);
    }
  }

  /** Clear failed online-voice flags so user can retry browser neural voices. */
  retryOnlineVoices(): void {
    this.failedVoiceURIs.clear();
    this.failedRemoteProviders.clear();
    this.autoSwitchedToCloud = false;
    this.statusNotice = null;
    this.activeVoice = this.getCandidateVoices(this.accent)[0] ?? null;
    if (this.isPlaying) {
      this.speakCurrentChunk(false, 0);
    } else {
      this.emit();
    }
  }

  dismissNotice(): void {
    this.statusNotice = null;
    this.emit();
  }

  pause(): void {
    if (!this.supported) return;
    this.runToken += 1;
    this.clearTimers();
    this.stopSnippetAudio();
    this.isBuffering = false;

    if (this.isPlaying) {
      if (this.resolveActiveEngine() === 'cloud_mp3') {
        this.pauseArticleAudio(false);
      } else {
        this.safeCancelWebSpeech();
      }
      this.isPlaying = false;
      this.isPaused = true;
      this.emit();
    }
  }

  resume(): void {
    if (!this.supported || !this.isActive || this.queue.length === 0) return;
    this.stopSnippetAudio();
    this.snippetToken += 1;
    this.isPlaying = true;
    this.isPaused = false;

    const cur = this.queue[this.cursor];
    const expectedKey = cur ? `${this.cursor}::${this.accent}::${cur.text}` : null;

    // Exact-millisecond resume for Cloud MP3 if the same chunk is paused in place!
    if (
      this.resolveActiveEngine() === 'cloud_mp3' &&
      this.articleAudio &&
      expectedKey &&
      this.articleAudioChunkKey === expectedKey &&
      this.articleAudio.src &&
      !this.articleAudio.ended
    ) {
      const myToken = ++this.runToken;
      this.articleAudio.playbackRate = this.rate;
      this.articleAudio.onended = () => {
        if (myToken !== this.runToken || !this.isPlaying) return;
        this.articleAudioChunkKey = null;
        this.advanceToNextChunk(true);
      };
      this.emit();
      this.articleAudio.play().catch(() => {
        if (myToken === this.runToken && this.isPlaying) {
          this.speakCurrentChunk(false, 0);
        }
      });
      return;
    }

    this.speakCurrentChunk(false, 0);
  }

  togglePlayPause(): void {
    if (this.isPlaying) this.pause();
    else if (this.isPaused && this.isActive) this.resume();
  }

  prevParagraph(): void {
    if (!this.isActive || this.queue.length === 0) return;
    const curPara = this.queue[this.cursor]?.paraSeq ?? 0;
    const targetPara = Math.max(0, curPara - 1);
    const idx = this.queue.findIndex((c) => c.paraSeq === targetPara);
    if (idx >= 0) {
      this.cursor = idx;
      this.articleAudioChunkKey = null;
      if (this.isPlaying) this.speakCurrentChunk(false, 0);
      else this.emit();
    }
  }

  nextParagraph(): void {
    if (!this.isActive || this.queue.length === 0) return;
    const curPara = this.queue[this.cursor]?.paraSeq ?? 0;
    const idx = this.queue.findIndex((c) => c.paraSeq > curPara);
    if (idx >= 0) {
      this.cursor = idx;
      this.articleAudioChunkKey = null;
      if (this.isPlaying) this.speakCurrentChunk(false, 0);
      else this.emit();
    }
  }

  setAccent(accent: AccentMode): void {
    this.accent = accent;
    this.statusNotice = null;
    this.articleAudioChunkKey = null;
    this.activeVoice = this.getCandidateVoices(accent)[0] ?? null;
    try {
      localStorage.setItem(ACCENT_STORAGE_KEY, accent);
    } catch {
      // ignore
    }
    if (this.isPlaying) {
      this.speakCurrentChunk(false, 0);
    } else {
      this.emit();
    }
  }

  toggleAccent(): void {
    this.setAccent(this.accent === 'en-US' ? 'en-GB' : 'en-US');
  }

  setRate(rate: SpeechRate): void {
    this.rate = rate;
    try {
      localStorage.setItem(RATE_STORAGE_KEY, String(rate));
    } catch {
      // ignore
    }
    if (this.isPlaying) {
      if (this.resolveActiveEngine() === 'cloud_mp3' && this.articleAudio && !this.articleAudio.paused) {
        // Live real-time playback speed adjustment without restarting sentence!
        this.articleAudio.playbackRate = rate;
        this.emit();
      } else {
        this.speakCurrentChunk(false, 0);
      }
    } else {
      this.emit();
    }
  }

  cycleRate(): void {
    const rates: SpeechRate[] = [0.75, 0.9, 1.0, 1.15, 1.25];
    const next = rates[(rates.indexOf(this.rate) + 1) % rates.length];
    this.setRate(next);
  }

  toggleLoopParagraph(): void {
    this.loopParagraph = !this.loopParagraph;
    this.emit();
  }

  stop(): void {
    this.runToken += 1;
    this.snippetToken += 1;
    this.clearTimers();
    this.stopSnippetAudio();
    this.pauseArticleAudio(true);
    this.safeCancelWebSpeech();
    this.currentUtterance = null;
    this.activeVoice = null;
    this.isActive = false;
    this.isPlaying = false;
    this.isPaused = false;
    this.isBuffering = false;
    this.statusNotice = null;
    this.queue = [];
    this.cursor = 0;
    this.emit();
  }
}

export const ttsEngine = new KaoyanTTSEngine();
