import React, { useState, useEffect, useCallback, useRef } from 'react';
import { GameState, PlayMetrics } from '../types';
import { WIN_STORY_PARAGRAPHS, LOSE_STORY_PARAGRAPHS, EASTER_EGG_CATALOG } from '../storyContent';
import { formatDuration } from '../fsUtils';
import HackerRainBackground from './HackerRainBackground';
import {
  CheckCircle2,
  ShieldAlert,
  Clock,
  Terminal,
  Sparkles,
  Lightbulb,
  Copy,
  Check,
  RotateCcw,
  ExternalLink,
  History,
  FastForward,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';

interface EndingScreenProps {
  outcome: GameState.WIN | GameState.LOSE;
  metrics: PlayMetrics;
  hasCheckpoint: boolean;
  onRestoreCheckpoint: () => void;
  onRestartFresh: () => void;
}

function calcEndingStepDelay(text: string): number {
  const len = text.replace(/\s+/g, '').length;
  if (len <= 24) return 2200;
  if (len <= 60) return 3100;
  return Math.min(4600, 2600 + len * 22);
}

const EndingScreen: React.FC<EndingScreenProps> = ({
  outcome,
  metrics,
  hasCheckpoint,
  onRestoreCheckpoint,
  onRestartFresh,
}) => {
  const [copied, setCopied] = useState(false);
  const [showEggDetails, setShowEggDetails] = useState(false);
  const isWin = outcome === GameState.WIN;
  const paragraphs = isWin ? WIN_STORY_PARAGRAPHS : LOSE_STORY_PARAGRAPHS;

  // 逐步揭晓阶段：
  // 0 = 仅标题卡出现
  // 1..paragraphs.length = 逐段淡入结局正文
  // paragraphs.length + 1 = 寄语 / 拦截回溯提示
  // paragraphs.length + 2 = 战绩卡 + 操作按钮（全部展现完毕）
  const totalSteps = paragraphs.length + 2;
  const prefersReduced =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const [revealStep, setRevealStep] = useState<number>(() => (prefersReduced ? totalSteps : 0));
  const timerRef = useRef<number | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const advanceOneStep = useCallback(() => {
    clearTimer();
    setRevealStep((prev) => Math.min(totalSteps, prev + 1));
  }, [clearTimer, totalSteps]);

  const revealAllNow = useCallback(() => {
    clearTimer();
    setRevealStep(totalSteps);
  }, [clearTimer, totalSteps]);

  // 自动按舒适阅读节奏逐步显现
  useEffect(() => {
    if (revealStep >= totalSteps) return;
    clearTimer();

    let waitMs = 1300;
    if (revealStep === 0) {
      waitMs = 1200;
    } else if (revealStep <= paragraphs.length) {
      waitMs = calcEndingStepDelay(paragraphs[revealStep - 1]);
    } else {
      waitMs = 1900;
    }

    timerRef.current = window.setTimeout(() => {
      setRevealStep((prev) => Math.min(totalSteps, prev + 1));
    }, waitMs);

    return clearTimer;
  }, [clearTimer, paragraphs, revealStep, totalSteps]);

  // 键盘空格/回车推进一步，方便玩家掌控节奏
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (revealStep >= totalSteps) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        advanceOneStep();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [advanceOneStep, revealStep, totalSteps]);

  // 仅当内容真的接近底部溢出时才滚到底部，避免每段淡入抢帧抖动
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    if (el.scrollHeight > el.clientHeight + 8) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [revealStep]);

  const elapsedMs = (metrics.finishedAt || Date.now()) - metrics.startedAt;
  const durationText = formatDuration(elapsedMs);
  const foundEggSet = new Set(metrics.easterEggsFound);
  const foundEggs = EASTER_EGG_CATALOG.filter((egg) => foundEggSet.has(egg.id));
  const totalEggCount = EASTER_EGG_CATALOG.length;
  const eggCount = foundEggs.length;
  const remainingEggCount = Math.max(0, totalEggCount - eggCount);
  const foundSideCount = foundEggs.filter((e) => e.category === '隐藏支线').length;
  const totalSideCount = EASTER_EGG_CATALOG.filter((e) => e.category === '隐藏支线').length;
  const foundCmdCount = foundEggs.filter((e) => e.category === '终端彩蛋').length;
  const totalCmdCount = EASTER_EGG_CATALOG.filter((e) => e.category === '终端彩蛋').length;

  const shareText = isWin
    ? `我在《电脑逃生》中达成了【HAPPY END · 审判】！耗时 ${durationText}，共敲下 ${metrics.commandCount} 条终端指令，发现 ${eggCount}/${totalEggCount} 处隐藏细节，成功把真相送出了老机房。\n在线试玩：https://escape-computer.hedyyy.cn/`
    : `我在《电脑逃生》中触发了【BAD END · 拦截】……证据包被防火墙病毒审查拦下，准备回溯重查隐藏线索！\n在线试玩：https://escape-computer.hedyyy.cn/`;

  const handleCopyShare = (e: React.MouseEvent) => {
    e.stopPropagation();
    navigator.clipboard
      ?.writeText(shareText)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      })
      .catch(() => {});
  };

  const isFullyRevealed = revealStep >= totalSteps;

  return (
    <div
      ref={scrollContainerRef}
      className="relative h-screen w-screen overflow-y-auto flex items-center justify-center p-8 font-mono text-zinc-200"
      onClick={() => {
        if (!isFullyRevealed) advanceOneStep();
      }}
    >
      {/* 改造后的纯黑客科技感代码雨背景 */}
      <HackerRainBackground variant={isWin ? 'win' : 'lose'} />

      <div className="relative z-10 w-full max-w-3xl my-auto space-y-6 py-6">
        {/* 结局标题与逐步显现的正文卡（去掉实时重算的 backdrop-blur 以保证 60fps 丝滑淡入） */}
        <div
          className={`p-7 rounded-xl border shadow-2xl ${
            isWin
              ? 'bg-[#06110b]/92 border-emerald-500/40 shadow-emerald-950/50'
              : 'bg-[#130608]/92 border-rose-500/45 shadow-rose-950/50'
          }`}
        >
          <div className="flex items-center gap-3 mb-5">
            {isWin ? (
              <CheckCircle2 className="text-emerald-400 shrink-0" size={28} />
            ) : (
              <ShieldAlert className="text-rose-400 shrink-0" size={28} />
            )}
            <div>
              <div
                className={`text-xs uppercase tracking-[0.22em] ${
                  isWin ? 'text-emerald-400/80' : 'text-rose-400/80'
                }`}
              >
                {isWin ? 'TRANSMISSION VERIFIED · CASE CLOSED' : 'FIREWALL INTERCEPT · SESSION TERMINATED'}
              </div>
              <h1
                className={`text-2xl sm:text-3xl font-bold mt-0.5 ${
                  isWin ? 'text-emerald-300' : 'text-rose-400'
                }`}
              >
                {isWin ? 'HAPPY END —— 审判' : 'BAD END —— 拦截'}
              </h1>
            </div>
          </div>

          {/* 结局正文：按阅读节奏一段一段优雅淡入 */}
          <div className="space-y-4 text-[15px] leading-8 text-zinc-200">
            {paragraphs.map((para, idx) =>
              revealStep >= idx + 1 ? (
                <p key={idx} className="animate-ending-fade">
                  {para}
                </p>
              ) : null
            )}
          </div>

          {/* 寄语或坏结局回溯提示 */}
          {revealStep >= paragraphs.length + 1 && (
            <div className="animate-ending-fade">
              {isWin ? (
                <p className="text-sky-400 text-sm mt-6 pt-4 border-t border-emerald-500/25">
                  感谢游玩，期待与你的下次见面。^—^
                </p>
              ) : (
                <div className="mt-6 space-y-3">
                  <p className="text-sky-400 text-sm">……数据已删除……</p>
                  <div className="p-4 rounded-lg bg-black/55 border border-rose-500/35 text-xs text-rose-200/90 space-y-1.5 leading-relaxed">
                    <div className="font-bold text-rose-400">[拦截回溯提示]</div>
                    <p>• 你打包发送的证据中混入了带追踪病毒的文件，所以才会在传输途中被防火墙拦截。</p>
                    <p>
                      • 可以点击下方「回溯至传输前」继续排查——记得再仔细翻一遍运营文件夹里的每一份通知，看看有没有漏掉什么藏起来的求救线索。
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 逐步显示期间的轻提示与快捷跳过 */}
          {!isFullyRevealed && (
            <div className="mt-6 pt-3 border-t border-white/10 flex items-center justify-between text-xs text-zinc-400 select-none">
              <span className="flex items-center gap-2">
                <span className="inline-block w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                <span>点击空白处或按 空格 / Enter 显示下一段…</span>
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  revealAllNow();
                }}
                className="inline-flex items-center gap-1 text-zinc-300 hover:text-white underline cursor-pointer"
              >
                <FastForward size={12} />
                <span>全部显示</span>
              </button>
            </div>
          )}
        </div>

        {/* 全部正文读完后浮现：无剧透战绩卡 + 按钮 */}
        {isFullyRevealed && (
          <div className="space-y-5 animate-ending-fade" onClick={(e) => e.stopPropagation()}>
            <div className="p-5 rounded-xl bg-zinc-950/92 border border-zinc-800/90">
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-bold uppercase tracking-widest text-zinc-400">
                  本次终端逃生记录（无剧透）
                </span>
                <button
                  type="button"
                  onClick={handleCopyShare}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded text-xs bg-zinc-800/90 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 transition cursor-pointer"
                >
                  {copied ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
                  <span>{copied ? '已复制分享文案' : '复制战绩分享'}</span>
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-3 rounded bg-black/55 border border-zinc-800/80">
                  <div className="text-zinc-500 flex items-center gap-1 mb-1">
                    <Clock size={12} /> 逃生耗时
                  </div>
                  <div className="text-zinc-100 font-bold text-sm">{durationText}</div>
                </div>
                <div className="p-3 rounded bg-black/55 border border-zinc-800/80">
                  <div className="text-zinc-500 flex items-center gap-1 mb-1">
                    <Terminal size={12} /> 指令次数
                  </div>
                  <div className="text-zinc-100 font-bold text-sm">{metrics.commandCount} 次</div>
                </div>
                <div className="p-3 rounded bg-black/55 border border-zinc-800/80">
                  <div className="text-zinc-500 flex items-center gap-1 mb-1">
                    <Sparkles size={12} /> 发现彩蛋
                  </div>
                  <div className="text-zinc-100 font-bold text-sm">
                    {eggCount} / {totalEggCount} 处
                  </div>
                </div>
                <div className="p-3 rounded bg-black/55 border border-zinc-800/80">
                  <div className="text-zinc-500 flex items-center gap-1 mb-1">
                    <Lightbulb size={12} /> 查看提示
                  </div>
                  <div className="text-zinc-100 font-bold text-sm">{metrics.hintsUsed} 次</div>
                </div>
              </div>

              {/* 可展开的本次发现彩蛋详情 */}
              <div className="mt-4 pt-3 border-t border-zinc-800/80">
                <button
                  type="button"
                  onClick={() => setShowEggDetails((v) => !v)}
                  className="w-full flex items-center justify-between text-xs text-zinc-300 hover:text-emerald-300 transition cursor-pointer"
                >
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <Sparkles size={13} className="text-amber-400" />
                    <span>
                      查看本次发现的彩蛋与隐藏细节（已发现 {eggCount} / {totalEggCount}）
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-1 text-zinc-500">
                    <span>{showEggDetails ? '收起' : '展开详情'}</span>
                    {showEggDetails ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                  </span>
                </button>

                {showEggDetails && (
                  <div className="mt-3 space-y-2.5 text-xs">
                    {foundEggs.length === 0 ? (
                      <div className="p-3 rounded bg-black/45 border border-zinc-800/80 text-zinc-400 leading-relaxed">
                        这一局你一路直奔主线，还没有触发隐藏支线或终端彩蛋。可以点击下方「回到传输前继续探索」，翻翻机房里的非主线档案、猫咪相册，或者在终端试试常见的 Linux / 趣味指令。
                      </div>
                    ) : (
                      <ul className="space-y-2 max-h-60 overflow-y-auto pr-1">
                        {foundEggs.map((egg) => (
                          <li
                            key={egg.id}
                            className="p-2.5 rounded bg-black/50 border border-zinc-800/80 flex items-start justify-between gap-3"
                          >
                            <div className="space-y-0.5 min-w-0">
                              <div className="text-zinc-100 font-semibold">{egg.title}</div>
                              <div className="text-zinc-400 leading-relaxed">{egg.detail}</div>
                            </div>
                            <span className="shrink-0 text-[10px] px-2 py-0.5 rounded bg-zinc-900 border border-zinc-700/80 text-zinc-300">
                              {egg.category}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}

                    {remainingEggCount > 0 ? (
                      <div className="text-[11px] text-zinc-500 pt-1 flex flex-wrap items-center justify-between gap-2">
                        <span>
                          分类进度：隐藏支线 {foundSideCount}/{totalSideCount} · 终端彩蛋 {foundCmdCount}/{totalCmdCount}
                        </span>
                        <span>还有 {remainingEggCount} 处未发现（不剧透，留待探索）</span>
                      </div>
                    ) : (
                      <div className="text-[11px] text-emerald-400 pt-1">
                        你已收集全部 {totalEggCount} 处隐藏支线与终端彩蛋，堪称 B2 机房活地图！
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap gap-3">
                {hasCheckpoint && (
                  <button
                    type="button"
                    onClick={onRestoreCheckpoint}
                    className={`inline-flex items-center gap-2 px-4 py-2 rounded text-sm font-semibold border backdrop-blur-sm transition cursor-pointer ${
                      isWin
                        ? 'bg-emerald-950/60 border-emerald-500/60 text-emerald-200 hover:bg-emerald-500/25'
                        : 'bg-rose-950/70 border-rose-500 text-rose-100 hover:bg-rose-600/35'
                    }`}
                  >
                    <History size={15} />
                    <span>{isWin ? '回到传输前继续探索' : '回溯至传输前（重新整理证据）'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onRestartFresh}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded text-sm bg-zinc-950/75 border border-zinc-700 text-zinc-300 hover:border-amber-500/60 hover:text-amber-300 transition cursor-pointer"
                >
                  <RotateCcw size={15} />
                  <span>清除存档重开一局</span>
                </button>
              </div>

              <a
                href="https://gameorganize.hedyyy.cn/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs text-zinc-300 hover:text-emerald-300 transition bg-black/40 px-3 py-1.5 rounded border border-zinc-800/80"
              >
                <span>前往特殊事件档案库，发现更多网页解谜</span>
                <ExternalLink size={13} />
              </a>
            </div>
          </div>
        )}

        <div ref={bottomRef} />
      </div>
    </div>
  );
};

export default EndingScreen;
