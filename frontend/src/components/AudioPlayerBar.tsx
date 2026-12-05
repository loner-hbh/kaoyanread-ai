import { sampleReader } from '../portable';
import { useState } from 'react';
import {
  AlertCircle,
  Check,
  Cloud,
  Cpu,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Repeat1,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import { ttsEngine, type EngineMode, type TTSState } from '../utils/tts';

interface AudioPlayerBarProps {
  ttsState: TTSState;
  hasBottomConflict: boolean; // Shifts slightly up if range-select bar is also visible
}

export function AudioPlayerBar({ ttsState, hasBottomConflict }: AudioPlayerBarProps) {
  const [voiceMenuOpen, setVoiceMenuOpen] = useState(false);

  if (!ttsState.isActive) return null;

  const paraDisplay =
    ttsState.activeParaSeq !== null ? ttsState.activeParaSeq + 1 : 1;

  const exactAccentVoices = ttsState.availableVoices.filter(
    (v) => v.lang.toLowerCase() === ttsState.accent.toLowerCase()
  );
  const otherEnglishVoices = ttsState.availableVoices.filter(
    (v) => v.lang.toLowerCase() !== ttsState.accent.toLowerCase()
  );

  const engineLabel =
    ttsState.activeEngine === 'cloud_mp3'
      ? '云端 MP3 流'
      : ttsState.voiceIsLocal
      ? '本地离线语音'
      : '浏览器在线语音';

  const engineOptions: Array<{
    mode: EngineMode;
    title: string;
    desc: string;
    icon: typeof Sparkles;
  }> = [
    {
      mode: 'auto',
      title: '智能双擎（推荐）',
      desc: '自动识别设备：有本机英文语音优先本地，Windows Edge 无语音包自动走云端 MP3',
      icon: Sparkles,
    },
    {
      mode: 'cloud_mp3',
      title: '云端标准 MP3（全平台免配置）',
      desc: '不依赖系统语音包，美音/英音稳定发声，支持无损实时调速与断点暂停',
      icon: Cloud,
    },
    {
      mode: 'webspeech',
      title: '浏览器内置语音',
      desc: '使用浏览器/系统语音引擎，可在下方手动指定具体音色',
      icon: Cpu,
    },
  ];

  return (
    <div
      data-selection-popover="true"
      className={`fixed left-1/2 -translate-x-1/2 z-40 flex flex-col items-center gap-2 max-w-[95vw] no-drag-chrome ${
        hasBottomConflict ? 'bottom-16' : 'bottom-4'
      }`}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Voice Picker & Dual-Engine Diagnostics Popover */}
      {voiceMenuOpen && (
        <div
          className="w-[min(370px,92vw)] rounded-2xl border shadow-2xl overflow-hidden flex flex-col"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text-primary)',
          }}
        >
          <div
            className="px-3.5 py-2.5 border-b flex items-center justify-between gap-2"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div className="min-w-0">
              <div className="text-xs font-bold flex items-center gap-1.5">
                <SlidersHorizontal className="w-3.5 h-3.5" style={{ color: 'var(--accent-primary)' }} />
                <span>朗读引擎与音色设置</span>
              </div>
              <div className="text-[10px] truncate mt-0.5" style={{ color: 'var(--text-muted)' }}>
                当前：{ttsState.voiceName}（{engineLabel}）
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                onClick={() => ttsEngine.testCurrentVoice()}
                className="px-2 py-1 rounded-lg text-[11px] font-medium cursor-pointer hover:opacity-85 whitespace-nowrap"
                style={{
                  backgroundColor: 'var(--accent-primary-soft)',
                  color: 'var(--accent-primary)',
                }}
              >
                测试发声
              </button>
              <button
                onClick={() => setVoiceMenuOpen(false)}
                className="p-1 rounded-lg hover:opacity-75 cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
                aria-label="关闭音色设置"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="max-h-72 scroll-pane p-2.5 space-y-2 text-xs">
            {/* Dual-Engine Mode Selector */}
            <div className="space-y-1.5">
              <div className="px-1 text-[10px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                朗读音频引擎
              </div>
              {engineOptions.map(({ mode, title, desc, icon: Icon }) => {
                const selected = ttsState.engineMode === mode;
                return (
                  <button
                    key={mode}
                    onClick={() => ttsEngine.setEngineMode(mode)}
                    className="w-full text-left px-2.5 py-2 rounded-xl border flex items-start justify-between gap-2 cursor-pointer hover:opacity-90"
                    style={{
                      backgroundColor: selected
                        ? 'var(--accent-primary-soft)'
                        : 'var(--bg-surface)',
                      borderColor: selected
                        ? 'var(--accent-primary)'
                        : 'var(--border-subtle)',
                    }}
                  >
                    <div className="flex items-start gap-2 min-w-0">
                      <Icon
                        className="w-3.5 h-3.5 mt-0.5 shrink-0"
                        style={{ color: selected ? 'var(--accent-primary)' : 'var(--text-secondary)' }}
                      />
                      <div className="min-w-0">
                        <div className="font-semibold text-[11.5px]">{title}</div>
                        <div className="text-[10px] leading-snug mt-0.5" style={{ color: 'var(--text-muted)' }}>
                          {desc}
                        </div>
                      </div>
                    </div>
                    {selected && (
                      <Check
                        className="w-3.5 h-3.5 mt-0.5 shrink-0"
                        style={{ color: 'var(--accent-primary)' }}
                      />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Browser Voices List (collapsible/shown below) */}
            {ttsState.availableVoices.length > 0 && (
              <div className="pt-1 space-y-1">
                <div className="px-1 flex items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                    浏览器检测到的英文音色（点击可手动指定）
                  </span>
                  {ttsState.hasRemoteFallback && (
                    <button
                      onClick={() => ttsEngine.retryOnlineVoices()}
                      className="inline-flex items-center gap-0.5 text-[10px] underline cursor-pointer"
                      style={{ color: 'var(--accent-amber)' }}
                    >
                      <RefreshCw className="w-2.5 h-2.5" />
                      重置状态
                    </button>
                  )}
                </div>

                {[...exactAccentVoices.slice(0, 12), ...otherEnglishVoices.slice(0, 6)].map((v) => {
                  const selected =
                    ttsState.activeEngine === 'webspeech' &&
                    ttsState.preferredVoiceURI === v.voiceURI;
                  const active =
                    ttsState.activeEngine === 'webspeech' && ttsState.voiceURI === v.voiceURI;
                  return (
                    <button
                      key={v.voiceURI}
                      onClick={() => ttsEngine.selectVoice(v.voiceURI)}
                      className="w-full text-left px-2.5 py-1.5 rounded-lg border flex items-center justify-between gap-2 cursor-pointer hover:opacity-90"
                      style={{
                        backgroundColor: selected
                          ? 'var(--accent-primary-soft)'
                          : active
                          ? 'var(--bg-muted)'
                          : 'transparent',
                        borderColor: selected ? 'var(--accent-primary)' : 'transparent',
                      }}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium text-[11px]">{v.name}</div>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className="text-[10px] font-mono" style={{ color: 'var(--text-muted)' }}>
                            {v.lang}
                          </span>
                          <span
                            className="text-[9.5px] px-1.5 rounded"
                            style={{
                              backgroundColor: v.failed
                                ? 'var(--accent-amber-soft)'
                                : v.localService
                                ? 'var(--accent-emerald-soft)'
                                : 'var(--accent-primary-soft)',
                              color: v.failed
                                ? 'var(--accent-amber)'
                                : v.localService
                                ? 'var(--accent-emerald)'
                                : 'var(--accent-primary)',
                            }}
                          >
                            {v.failed ? '本次无响应' : v.localService ? '本地离线' : '在线自然'}
                          </span>
                        </div>
                      </div>
                      {(selected || active) && (
                        <Check
                          className="w-3.5 h-3.5 shrink-0"
                          style={{ color: selected ? 'var(--accent-primary)' : 'var(--text-muted)' }}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div
            className="px-3.5 py-2 border-t text-[10px] leading-relaxed"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-muted)',
            }}
          >
            提示：云端标准 MP3 支持整句预加载与美/英双口音切换，无需在 Windows 安装任何额外语音包；点查单词「美/英」默认优先真人词典发音。
          </div>
        </div>
      )}

      {/* Diagnostic / Auto-fallback Notice Toast */}
      {ttsState.statusNotice && !voiceMenuOpen && (
        <div
          className="px-3 py-1.5 rounded-xl border shadow-lg flex items-center gap-2 text-[11px] max-w-[92vw]"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--accent-amber)',
            color: 'var(--accent-amber)',
          }}
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <button
            onClick={() => setVoiceMenuOpen(true)}
            className="text-left hover:underline cursor-pointer truncate"
            title={ttsState.statusNotice}
          >
            {ttsState.statusNotice}
          </button>
          <button
            onClick={() => ttsEngine.dismissNotice()}
            className="p-0.5 rounded hover:opacity-75 cursor-pointer shrink-0"
            aria-label="关闭提示"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* Main Floating Player Bar */}
      <div
        className="flex items-center gap-1.5 sm:gap-2 px-3 py-2 rounded-2xl border shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-elevated)',
          borderColor: 'var(--accent-primary)',
          color: 'var(--text-primary)',
        }}
      >
        {/* Status & Paragraph Indicator */}
        <div className="hidden sm:flex items-center gap-1.5 pr-1 text-xs shrink-0">
          {ttsState.activeEngine === 'cloud_mp3' ? (
            <Cloud
              className={`w-4 h-4 ${ttsState.isPlaying ? 'animate-pulse' : ''}`}
              style={{ color: 'var(--accent-primary)' }}
            />
          ) : (
            <Volume2
              className={`w-4 h-4 ${ttsState.isPlaying ? 'animate-pulse' : ''}`}
              style={{ color: 'var(--accent-primary)' }}
            />
          )}
          <span className="font-medium whitespace-nowrap">
            第 {paraDisplay}/{ttsState.totalParas} 段
          </span>
        </div>

        {/* Transport Controls */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={() => ttsEngine.prevParagraph()}
            className="p-1.5 rounded-lg hover:opacity-80 cursor-pointer"
            style={{ backgroundColor: 'var(--bg-muted)', color: 'var(--text-primary)' }}
            title="上一段"
            aria-label="上一段"
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={() => ttsEngine.togglePlayPause()}
            className="p-2 rounded-xl text-white cursor-pointer hover:opacity-90"
            style={{ backgroundColor: 'var(--accent-primary)' }}
            title={
              ttsState.isBuffering
                ? '正在加载音频...'
                : ttsState.isPlaying
                ? '暂停朗读'
                : '继续朗读'
            }
            aria-label={ttsState.isPlaying ? '暂停朗读' : '继续朗读'}
          >
            {ttsState.isBuffering ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : ttsState.isPlaying ? (
              <Pause className="w-4 h-4" />
            ) : (
              <Play className="w-4 h-4" />
            )}
          </button>

          <button
            onClick={() => ttsEngine.nextParagraph()}
            className="p-1.5 rounded-lg hover:opacity-80 cursor-pointer"
            style={{ backgroundColor: 'var(--bg-muted)', color: 'var(--text-primary)' }}
            title="下一段"
            aria-label="下一段"
          >
            <SkipForward className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Accent US / UK One-Tap Switch */}
        <button
          onClick={() => ttsEngine.toggleAccent()}
          className="px-2 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
          style={{
            backgroundColor: 'var(--accent-primary-soft)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--accent-primary)',
          }}
          title={`当前：${ttsState.voiceName}（点击一键切换美音/英音）`}
        >
          {ttsState.accent === 'en-US' ? '美音 US' : '英音 UK'}
        </button>

        {/* Speed Cycler */}
        <button
          onClick={() => ttsEngine.cycleRate()}
          className="px-2 py-1.5 rounded-lg border text-xs font-mono font-semibold cursor-pointer whitespace-nowrap shrink-0"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-primary)',
          }}
          title="点击切换语速（0.75x - 1.25x）"
        >
          {ttsState.rate.toFixed(2).replace(/\.00$/, '.0')}x
        </button>

        {/* Single Paragraph Loop Toggle */}
        <button
          onClick={() => ttsEngine.toggleLoopParagraph()}
          className="p-1.5 rounded-lg border cursor-pointer shrink-0"
          style={{
            backgroundColor: ttsState.loopParagraph
              ? 'var(--accent-amber-soft)'
              : 'var(--bg-surface)',
            borderColor: ttsState.loopParagraph
              ? 'var(--accent-amber)'
              : 'var(--border-subtle)',
            color: ttsState.loopParagraph ? 'var(--accent-amber)' : 'var(--text-muted)',
          }}
          title={ttsState.loopParagraph ? '单段循环精听：已开启' : '开启单段循环精听'}
        >
          <Repeat1 className="w-3.5 h-3.5" />
        </button>

        {/* Engine / Voice Picker Toggle */}
        {!sampleReader && <button
          onClick={() => setVoiceMenuOpen((v) => !v)}
          className="relative p-1.5 rounded-lg border cursor-pointer shrink-0"
          style={{
            backgroundColor: voiceMenuOpen
              ? 'var(--accent-primary-soft)'
              : 'var(--bg-surface)',
            borderColor: voiceMenuOpen
              ? 'var(--accent-primary)'
              : 'var(--border-subtle)',
            color: voiceMenuOpen ? 'var(--accent-primary)' : 'var(--text-secondary)',
          }}
          title={`切换引擎 / 选择音色（当前：${ttsState.voiceName}）`}
          aria-label="切换朗读引擎与音色"
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          {ttsState.statusNotice && (
            <span
              className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full"
              style={{ backgroundColor: 'var(--accent-amber)' }}
            />
          )}
        </button>}

        {/* Stop / Close */}
        <button
          onClick={() => {
            setVoiceMenuOpen(false);
            ttsEngine.stop();
          }}
          className="p-1.5 rounded-lg hover:opacity-75 cursor-pointer shrink-0"
          style={{ color: 'var(--text-muted)' }}
          title="停止朗读"
          aria-label="停止朗读"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
