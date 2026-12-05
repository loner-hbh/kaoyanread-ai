import { SampleVersions } from './SampleVersions';
import { portableReader, sampleReader } from '../portable';
import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  BookOpenCheck,
  Columns2,
  Compass,
  Feather,
  HelpCircle,
  Highlighter,
  Layers,
  Monitor,
  PenLine,
  RefreshCw,
  Smartphone,
  Sparkles,
  TextSelect,
  Volume2,
  X,
} from 'lucide-react';

interface HelpGuideModalProps {
  open: boolean;
  onClose: () => void;
  isCloudMode: boolean;
}

type GuideTab = 'workflow' | 'features' | 'gestures' | 'faq';

export function HelpGuideModal({ open, onClose, isCloudMode }: HelpGuideModalProps) {
  const [tab, setTab] = useState<GuideTab>('workflow');

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-black/45 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-2xl max-h-[86dvh] rounded-t-2xl sm:rounded-2xl border shadow-2xl flex flex-col overflow-hidden"
        style={{
          backgroundColor: 'var(--bg-elevated)',
          borderColor: 'var(--border-strong)',
          color: 'var(--text-primary)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="px-4 sm:px-5 py-3.5 border-b flex items-center justify-between gap-3 shrink-0 no-drag-chrome"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
              style={{ backgroundColor: 'var(--accent-primary)', color: '#fff' }}
            >
              <BookOpen className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold leading-tight truncate">
                KaoyanRead AI · 功能与使用指南
              </h2>
              <p className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                考研英语（一 / 二）外刊智能精读工作台 · 30 秒上手
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:opacity-75 cursor-pointer shrink-0"
            style={{ backgroundColor: 'var(--bg-muted)', color: 'var(--text-secondary)' }}
            aria-label="关闭指南"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {sampleReader ? (
          <div className="flex-1 scroll-pane p-5 space-y-3 text-sm">
            <h3 className="font-semibold">单篇样刊体验版 · 共 1 篇</h3>
            <p>轻点单词可查看文中义；选中短语或跨句文字可查看预置译文。点段落旁的喇叭可播放随刊录音。</p>
            <p>{portableReader ? 'Windows 样刊可离线阅读，阅读时请保持启动窗口开启。' : '浏览器会在当前设备保存已读标记。'}</p>
            <SampleVersions />
          </div>
        ) : (<>
        {/* 4 Tabs */}
        <div
          className="px-3 sm:px-5 py-2 border-b flex items-center gap-1.5 overflow-x-auto shrink-0 no-drag-chrome"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          {(
            [
              { id: 'workflow', label: '每日精读法', icon: Compass },
              { id: 'features', label: '功能与色标', icon: Sparkles },
              { id: 'gestures', label: '操作与朗读秘籍', icon: Smartphone },
              { id: 'faq', label: '常见问题', icon: HelpCircle },
            ] as const
          ).map(({ id, label, icon: Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                onClick={() => setTab(id)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                style={{
                  backgroundColor: active ? 'var(--accent-primary)' : 'var(--bg-muted)',
                  color: active ? '#fff' : 'var(--text-secondary)',
                }}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 scroll-pane safe-bottom p-4 sm:p-5 space-y-4 text-xs sm:text-[13px] leading-relaxed">
          {/* TAB 1: WORKFLOW */}
          {tab === 'workflow' && (
            <div className="space-y-3">
              <p style={{ color: 'var(--text-secondary)' }}>
                Windows 完整版可在启动窗口导入期刊、下载基础词库或配置自己的 Gemini 密钥。开源版附一篇原创样刊。先读完第一段，再点选 figure 查看它指代的数字；读完末段后，对照结构分析中的参考摘要。
              </p>

              {[
                {
                  step: '01',
                  title: '选定考卷目标与篇目',
                  desc: '在顶部切换「英语一 / 英语二」，左侧文章会自动按对应考卷适配度重排。优先阅读顶部「今日必读精读」，余力再按科技/经济/社会文化/教育医疗拓展泛读。',
                },
                {
                  step: '02',
                  title: '纯英文沉浸盲读 + 毫秒点查正音',
                  desc: '保持默认「纯英文盲读」模式先通读一遍，遇生词轻点单词秒出随刊词义（或已安装的本地词典）（含自动词形还原、真题考频、熟词僻义警示，以及「🔊 美 / 英」真人发音）。某一段卡壳时，轻点该段左侧的「译」小图标即可按需展开单段译文，不打断整篇杂志观感。',
                },
                {
                  step: '03',
                  title: '零偏差全文对照 + 整篇 / 单段精听',
                  desc: '切到「逐段对照」核对句法直译，或「全文整体」在宽屏下左右逐段精准对齐通读篇章润色译文（合并段文章支持双向比例同步滚动）；工具栏支持 3 档字号调节与「🔊 朗读」，播放器支持一键切美音/英音、0.75x–1.25x 语速与单段循环。',
                },
                {
                  step: '04',
                  title: '文末写中/英文主旨总结，接受 AI 严苛精批',
                  desc: '读完后在文末写下文章大意（中文测主旨与逻辑理解；英文叠加语法、中式英语逐条红绿纠错与本文高分词迁移建议），对照 AI 阅卷反馈反复修改提分，并可点击范文旁「🔊 朗读范文」跟读吸收。',
                },
                {
                  step: '05',
                  title: '复盘右侧考研词频与写作迁移表达',
                  desc: '打开右侧「考研词汇 / 地道表达」抽屉，优先复习琥珀标识的熟词僻义与「作文高分迁移」表达。点击任意词条左侧正文自动滚动并脉冲高亮原段，读完点「标记已读」记录进度。',
                },
              ].map((item) => (
                <div
                  key={item.step}
                  className="p-3.5 rounded-xl border flex items-start gap-3"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <span
                    className="font-mono font-bold text-xs px-2 py-1 rounded-lg shrink-0"
                    style={{
                      backgroundColor: 'var(--accent-primary-soft)',
                      color: 'var(--accent-primary)',
                    }}
                  >
                    {item.step}
                  </span>
                  <div className="space-y-1 min-w-0">
                    <div className="font-semibold text-[13.5px]">{item.title}</div>
                    <div style={{ color: 'var(--text-secondary)' }}>{item.desc}</div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* TAB 2: FEATURES & COLOR LEGEND */}
          {tab === 'features' && (
            <div className="space-y-4">
              {/* Live visual color legend */}
              <div
                className="p-3.5 rounded-xl border space-y-2.5"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <div className="font-semibold flex items-center gap-1.5">
                  <Highlighter className="w-4 h-4" style={{ color: 'var(--accent-primary)' }} />
                  正文高亮色标图例（开启「考研词高亮」时生效）
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                  <div
                    className="p-2.5 rounded-lg border space-y-1"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <span className="font-editorial text-sm word-token-vocab">implement</span>
                    <div style={{ color: 'var(--text-secondary)' }}>
                      蓝色虚线：考研大纲 / 真题核心词
                    </div>
                  </div>
                  <div
                    className="p-2.5 rounded-lg border space-y-1"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <span className="font-editorial text-sm word-token-polysemy">hinge</span>
                    <div style={{ color: 'var(--text-secondary)' }}>
                      琥珀实线：考研高频<strong>熟词僻义</strong>
                    </div>
                  </div>
                  <div
                    className="p-2.5 rounded-lg border space-y-1"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <span className="font-editorial text-sm range-hl range-hl-start range-hl-end">
                      strike a balance
                    </span>
                    <div style={{ color: 'var(--text-secondary)' }}>
                      连选模式：无缝荧光笔选中短语
                    </div>
                  </div>
                </div>
              </div>

              {/* 8 Feature Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[
                  {
                    icon: Volume2,
                    title: '智能朗读与精听训练',
                    desc: '查单词/短语优先播放标准真人美/英音频（离线自动降级本机语音）；整段/整篇连读自动高亮跟随，播放器支持美音/英音切换、0.75x–1.25x 调速、单段循环与手动音色选择。',
                  },
                  {
                    icon: PenLine,
                    title: '读后主旨总结 · AI 严苛精批',
                    desc: '文末支持用中文或英文概括文章大意，严格对标考研阅卷标准克制打分；英文总结额外提供逐条红绿语法/中式英语纠错、本文原词迁移建议及高分示范。',
                  },
                  {
                    icon: Layers,
                    title: '外刊级排版与零错位三模式对照',
                    desc: '自动识别章节小标题、编号要点、项目列表与引语块；支持纯英文盲读（左侧极简「译」标按需偷看）、逐段直译、以及宽屏逐段水平锁齐的全文润色对照，并内置 3 档字号调节。',
                  },
                  {
                    icon: BookOpenCheck,
                    title: '三重词频精准标注',
                    desc: '每词同步呈现「历年真题考频」「本篇出现次数」「通用语料库频次」，帮您把记忆精力花在最高频考点上。',
                  },
                  {
                    icon: AlertTriangle,
                    title: '熟词僻义重点排雷',
                    desc: '点击词典弹窗时自动置顶本文语境释义与熟词僻义解析（如 address 作“处理”、facility 作“熟练掌握”）。',
                  },
                  {
                    icon: Feather,
                    title: '地道表达与写作迁移',
                    desc: '右侧抽屉将文章表达分为「阅读高频搭配」与「作文高分迁移」，直接提供大作文同义替换建议。',
                  },
                  {
                    icon: Columns2,
                    title: '英语一 / 英语二双轨适配',
                    desc: '每篇文章均由 AI 分别评定英语一（学术思辨）与英语二（经管实用）适配分，一键切换自动重排推荐顺序。',
                  },
                  {
                    icon: RefreshCw,
                    title: '多主题护眼 + 云端自动出刊',
                    desc: '内置暖纸白、羊皮纸、护眼深色三套杂志主题；开源样刊可随时试读。',
                  },
                ].map(({ icon: Icon, title, desc }) => (
                  <div
                    key={title}
                    className="p-3 rounded-xl border space-y-1.5"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <div className="font-semibold flex items-center gap-1.5">
                      <Icon className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-primary)' }} />
                      <span>{title}</span>
                    </div>
                    <p className="m-0 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      {desc}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 3: GESTURES (IPAD/MOBILE & DESKTOP) */}
          {tab === 'gestures' && (
            <div className="space-y-3.5">
              <div
                className="p-3.5 rounded-xl border space-y-2.5"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <div className="font-semibold flex items-center gap-1.5 text-[13.5px]">
                  <Smartphone className="w-4 h-4" style={{ color: 'var(--accent-amber)' }} />
                  iPad / 手机触屏三大高效查词法
                </div>
                <ul className="m-0 pl-4 space-y-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
                  <li>
                    <strong style={{ color: 'var(--text-primary)' }}>查单个词 & 拆解整句：</strong>
                    直接<strong>轻点</strong>任意单词秒出离线词典；在底部弹出的查词抽屉里，点击
                    <strong>「AI 拆解所在整句」</strong>可一键解析整句长难句。
                  </li>
                  <li>
                    <strong style={{ color: 'var(--text-primary)' }}>
                      选短语 / 任意长度从句（推荐「连选短语」）：
                    </strong>
                    点阅读工具栏的{' '}
                    <span
                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded font-medium"
                      style={{
                        backgroundColor: 'var(--accent-amber-soft)',
                        color: 'var(--accent-amber)',
                      }}
                    >
                      <TextSelect className="w-3 h-3" /> 连选短语
                    </span>{' '}
                    → 依次点选多个词，或直接点起点词再点终点词（不限词数，可随时扩选/收缩）→ 点底部悬浮条的
                    <strong>「✨ AI 精解」</strong>。
                  </li>
                  <li>
                    <strong style={{ color: 'var(--text-primary)' }}>原生拖选也支持：</strong>
                    长按文字拖动 iOS 蓝色手柄选中多词后，轻点屏幕底部弹出的深蓝色
                    <strong>「AI 精解所选内容」</strong>胶囊条即可解析。
                  </li>
                  <li>
                    <strong style={{ color: 'var(--text-primary)' }}>添加到桌面 & 更新新刊：</strong>
                    Safari 点击「分享 → 添加到主屏幕」即可全屏当 App 用；以后每天早上只需点右上角
                    <strong>「刷新」</strong>按钮即可拉取今日新刊或升级新版本，无需清后台。
                  </li>
                </ul>
              </div>

              <div
                className="p-3.5 rounded-xl border space-y-2"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <div className="font-semibold flex items-center gap-1.5 text-[13.5px]">
                  <Monitor className="w-4 h-4" style={{ color: 'var(--accent-primary)' }} />
                  电脑桌面端操作
                </div>
                <ul className="m-0 pl-4 space-y-1.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                  <li>
                    <strong style={{ color: 'var(--text-primary)' }}>单击任意单词：</strong>
                    立刻弹出智能定位浮层展示离线词典与考频，按需点选 AI 语境精解或拆解整句。
                  </li>
                  <li>
                    <strong style={{ color: 'var(--text-primary)' }}>鼠标拖选短语/句子：</strong>
                    松手即刻触发 AI 语境精解，并内置<strong>智能词边界修正</strong>，不小心多扫过下一个词的单个字母也会自动裁齐。
                  </li>
                </ul>
              </div>

              <div
                className="p-3.5 rounded-xl border space-y-2"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <div className="font-semibold flex items-center gap-1.5 text-[13.5px]">
                  <Volume2 className="w-4 h-4" style={{ color: 'var(--accent-emerald)' }} />
                  朗读精听 & 读后主旨总结技巧
                </div>
                <ul className="m-0 pl-4 space-y-1.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                  <li>
                    <strong style={{ color: 'var(--text-primary)' }}>三层朗读入口 & 音色自选：</strong>
                    点词浮层可点<strong>「🔊 美 / 英」</strong>听真人单词正音；每段左侧小喇叭可<strong>从该段起读</strong>；工具栏<strong>「🔊 朗读」</strong>整篇连读，底部悬浮条支持切换<strong>美音/英音、语速、单段循环</strong>，点击右侧<strong>音色调节图标</strong>还可查看本地/在线音色列表并一键测试发声。
                  </li>
                  <li>
                    <strong style={{ color: 'var(--text-primary)' }}>主旨总结重写提分：</strong>
                    点文章顶部<strong>「写总结评分」</strong>可直达文末；支持「自动识别 / 中文总结 / 英文精批」，每次提交都会保存历史档次与分数（如第 1 稿 → 第 2 稿），且英文范文支持一键朗读跟读。
                  </li>
                </ul>
              </div>
            </div>
          )}

          {/* TAB 4: FAQ */}
          {tab === 'faq' && (
            <div className="space-y-2.5">
              {[
                {
                  q: '每天几点更新文章？电脑关机会影响吗？',
                  a: '开源版默认展示原创样刊；自托管维护者可自行发布更新。',
                },
                {
                  q: '点词查词典或 AI 划词会产生费用吗？',
                  a: '样刊的四个重点词可免密钥查看语境释义。短语/长难句 AI 精解使用您 Google AI Studio 未绑卡的免费层级密钥，且解析结果会自动缓存在设备本地，重复查看不二次消耗配额。',
                },
                {
                  q: '朗读语音需要付费吗？在 Windows Edge / iPad 上如何获得更好的音色？',
                  a: '完全免费且支持双擎智能切换。单词与短语查词默认优先播放真人美/英音频；整段/整篇朗读支持「智能双擎」：iPad/Chrome 自动调用本机高质量语音，Windows Edge 等缺少本机英文语音包的环境会自动切换至「云端标准 MP3 引擎」（含下一句预加载与美/英双口音，无需安装系统语音包）。点播放器右侧调节图标还可随时在云端 MP3 与浏览器音色间切换。',
                },
                {
                  q: '为什么读后主旨总结 AI 给分偏严格？',
                  a: '批改系统严格对标考研英语（一/二）真实阅卷尺度，刻意避免泛泛夸奖与虚高打分：遗漏核心转折、过度推断或英文存在明显语法/中式英语硬伤时都会直接扣分并逐条指出，帮您在考前精准排雷。',
                },
                {
                  q: '我的「已读状态」、主旨批改记录和缓存保存在哪里？',
                  a: isCloudMode
                    ? '当前为云端静态模式，您的已读标记、主题偏好、考卷选择、主旨总结多稿批改历史及 AI 划词缓存均安全保存在当前设备的浏览器本地存储（localStorage）中。'
                    : '当前为本地 FastAPI 模式，已读记录与划词缓存保存在本机 SQLite 数据库中，主旨批改历史保存在浏览器本地存储中。',
                },
                {
                  q: '如何查看离线词典词条数与当前 AI 引擎状态？',
                  a: '点击右上角右侧面板图标打开学习抽屉，切换到最右侧的「引擎与词库」标签即可查看当前模型、词库规模及外刊采集源列表。',
                },
              ].map((item) => (
                <div
                  key={item.q}
                  className="p-3.5 rounded-xl border space-y-1"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <div className="font-semibold text-[13px]">Q：{item.q}</div>
                  <div className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    {item.a}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        </>)}

        {/* Footer */}
        <div
          className="px-4 sm:px-5 py-3 border-t flex items-center justify-between gap-2 shrink-0 no-drag-chrome"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            随时点击顶部「?」按钮可再次打开本指南
          </span>
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer hover:opacity-90"
            style={{ backgroundColor: 'var(--accent-primary)' }}
          >
            我知道了
          </button>
        </div>
      </div>
    </div>
  );
}
