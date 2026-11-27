"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { ArrowDown, ArrowLeft, Check, ChevronRight, FileOutput, ListTree, PenLine, ScanText, Square } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { StreamingMarkdownView, type FigureMap } from "@/features/courses/md-view";
import { useSmoothText } from "@/lib/use-smooth-text";
import { useStickBottom } from "@/lib/use-stick-bottom";
import { ProgressFrontEffect } from "./progress-front-effect";
import type { ReviewState } from "./use-review";

type StageStatus = "pending" | "active" | "done";

function StageCard({ icon: Icon, label, status, children }: { icon: LucideIcon; label: string; status: StageStatus; children: ReactNode }) {
  return (
    <div
      data-status={status}
      className={cn(
        "min-w-0 rounded-xl border p-3 shadow-xs transition-colors duration-300",
        status === "active" && "border-amber-200 bg-amber-50/70",
        status === "done" && "border-neutral-200 bg-white",
        status === "pending" && "border-neutral-200 bg-white",
      )}
    >
      <div className="grid grid-cols-[28px_minmax(0,1fr)] items-center gap-2">
        <span
          className={cn(
            "grid size-7 place-items-center rounded-lg border bg-white",
            status === "active" && "border-transparent bg-amber-100 text-amber-700",
            status === "done" && "border-emerald-200 bg-emerald-50 text-emerald-600",
            status === "pending" && "border-neutral-200 text-neutral-300",
          )}
        >
          {status === "done" ? <Check className="size-3.5" strokeWidth={2.2} /> : <Icon className={cn("size-3.5", status === "active" && "motion-safe:animate-[stage-icon-wiggle_1.1s_ease-in-out_infinite]")} strokeWidth={2} />}
        </span>
        <div className="min-w-0">
          <span className={cn("block truncate text-[12.5px] font-semibold", status === "pending" ? "text-neutral-400" : "text-neutral-800")}>{label}</span>
          <div className={cn("mt-0.5 truncate text-[11.5px] leading-4", status === "pending" ? "text-neutral-400" : "text-neutral-500")}>{children}</div>
        </div>
      </div>
    </div>
  );
}

/**
 * 多文件生成流程直播（课件管理表格 contentOverride 原位渲染，demo 与真实工作台共用）：
 * 读取 → 规划 → 撰写三阶段卡 + 正文累计预览 + 单条进度。进度条只取 state.progress 权威快照，
 * 撰写条在规划结果到达（write 0/N）后才启用；左上角退出钮只退视图不停止任务（可从行内「查看生成直播」回来），
 * 停止钮发起 / 观战均可点（单用户：不一定停在发起窗口那个界面），走确认卡；batch_commit 开始后停止禁用。
 */
export function GenerationFlow({
  state,
  figureMap = {},
  onExit,
  onStop,
  stopDisabled = false,
}: {
  state: ReviewState;
  /** 已落库插图的 名字→文件id 映射：提交前新图未落库仍显示占位，提交后 / 旧图可真图渲染 */
  figureMap?: FigureMap;
  /** 退出直播视图（不停止任务）；不传则不渲染左上角钮 */
  onExit?: () => void;
  /** 停止生成（发起 / 观战均可，走确认卡）；不传则不渲染停止钮 */
  onStop?: () => void;
  /** 进入提交后：停止禁用（提交不可中断） */
  stopDisabled?: boolean;
}) {
  const { stage } = state;
  const started = state.phase !== "idle";
  const parsedCount = state.files.filter((f) => f.status === "parsed" || f.status === "writing" || f.status === "done").length;
  const readingFile = state.parsing.length ? state.files.find((f) => f.id === state.parsing[state.parsing.length - 1]) : undefined;
  const writeMode = state.progress.stage === "write";
  const bar = state.progress;
  const pct = bar.total > 0 ? (bar.completed / bar.total) * 100 : 0;
  const allOk = state.results.length > 0 && state.results.every((r) => r.ok);
  // 正常完成为静态绿色满条；有失败时保留真实计数，不伪造满条
  const fillPct = state.committed && allOk ? 100 : pct;
  const readFull = !writeMode && bar.total > 0 && bar.completed === bar.total;
  const previewRef = useRef<HTMLDivElement>(null);
  // 直播预览平滑渲染：收到的文本为目标，渲染长度恒速追赶，250ms 攒批的跳变变成匀速流动
  const smoothArtifact = useSmoothText(state.liveArtifact ?? "");
  // 贴底跟随：用户上翻即停，滚回底部自动恢复；离开底部时出「回到底部」悬浮钮
  const { follow, scrollToBottom } = useStickBottom(previewRef, !state.committed && !!state.liveArtifact);

  useEffect(() => {
    const preview = previewRef.current;
    if (!preview || !state.committed) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // 完成后回顶（跟随由 useStickBottom 负责，这里只管完成态）
    preview.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
  }, [state.committed]);

  const stageStatus = (which: "read" | "plan" | "write"): StageStatus => {
    if (!started) return "pending";
    if (which === "read") return stage === "parse" ? "active" : "done";
    if (which === "plan") return stage === "plan" ? "active" : stage === "parse" ? "pending" : "done";
    if (stage === "commit") return state.committed ? "done" : "active";
    return stage === "write" ? "active" : "pending";
  };

  return (
    <div
      data-testid="generation-flow"
      data-phase={stage}
      data-completed-count={state.files.filter((f) => f.status === "done").length}
      aria-busy={state.phase === "running"}
      className="@container/generation relative flex h-full w-full flex-col overflow-hidden rounded-none border-0 bg-transparent shadow-none motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300"
    >
      {onExit ? (
        <button
          type="button"
          aria-label="退出直播"
          title={state.phase === "done" ? "完成，关闭" : "退出直播（生成继续）"}
          onClick={onExit}
          className="absolute left-0 top-0 z-20 grid size-7 place-items-center rounded-md text-neutral-600 transition-colors hover:bg-black/[0.05] hover:text-neutral-900"
        >
          <ArrowLeft className="size-4" strokeWidth={2} />
        </button>
      ) : null}
      {onStop ? (
        <button
          type="button"
          aria-label="停止生成"
          title="停止生成"
          onClick={onStop}
          disabled={stopDisabled}
          className={cn(
            "absolute left-8 top-0 z-20 grid size-7 place-items-center rounded-md text-red-600 transition-colors hover:bg-red-50 hover:text-red-700",
            stopDisabled && "cursor-not-allowed opacity-40",
          )}
        >
          <Square className="size-3.5" strokeWidth={2} />
        </button>
      ) : null}

      <div className="shrink-0 p-2.5 pt-10">
        <div className="grid grid-cols-1 gap-2 md:grid-cols-[minmax(0,1fr)_20px_minmax(0,1fr)_20px_minmax(0,1fr)] md:gap-1.5">
          <StageCard icon={ScanText} label="读取" status={stageStatus("read")}>
            {!started ? "—" : state.stopping ? "正在停止…" : stage === "parse" && readingFile ? (
              <span key={readingFile.id} data-testid="reading-file-name" className="block truncate motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-1 motion-safe:duration-300">{readingFile.name}</span>
            ) : `已解析 ${parsedCount} 个文件`}
          </StageCard>
          <ChevronRight aria-hidden className="mx-auto hidden size-3.5 self-center text-neutral-400 md:block" strokeWidth={1.6} />
          <StageCard icon={ListTree} label="规划" status={stageStatus("plan")}>
            {!started ? "—" : state.stopping ? "正在停止…" : stage === "plan" ? "合并去重中" : stage === "parse" ? "—" : state.plan ? `${state.plan.sections} 节` : "—"}
          </StageCard>
          <ChevronRight aria-hidden className="mx-auto hidden size-3.5 self-center text-neutral-400 md:block" strokeWidth={1.6} />
          <StageCard icon={PenLine} label="撰写" status={stageStatus("write")}>
            {!started ? "—" : state.stopping ? "正在停止…" : state.committed ? "完成" : stage === "commit" ? "提交中…" : state.currentSection || "—"}
          </StageCard>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col px-2.5 pb-2.5">
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border bg-white shadow-xs">
          <div className="grid h-10 shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-4 border-b border-neutral-100 px-4">
          <div className="flex min-w-0 items-center gap-2 text-[13px] font-semibold text-neutral-700"><FileOutput className="size-4 shrink-0 text-neutral-500" strokeWidth={2} />正文</div>
          <div className="flex shrink-0 items-center justify-self-end gap-2.5">
            <div
              role="progressbar"
              aria-label={writeMode ? "全部文件撰写进度" : "文件读取进度"}
              aria-valuemin={0}
              aria-valuemax={bar.total}
              aria-valuenow={bar.completed}
              data-testid="generation-progress"
              className="relative z-10 h-1.5 w-56 shrink-0 rounded-full bg-[#e9eeeb] text-[#10b981] [clip-path:inset(-32px_0)]"
            >
              <div
                className={cn("relative h-full rounded-full transition-[width] duration-500", state.committed || readFull ? "bg-emerald-500" : "bg-[#10b981] opacity-75")}
                style={{ width: `${fillPct}%` }}
              />
              {fillPct > 0 && fillPct < 100 && (stage === "parse" || (writeMode && (stage === "write" || stage === "commit"))) ? (
                <ProgressFrontEffect variant="C" color="#10b981" left={`${fillPct}%`} transition />
              ) : null}
            </div>
            <span data-testid={writeMode ? "write-progress-count" : "read-progress-count"} className="shrink-0 whitespace-nowrap text-right text-[12px] tabular-nums text-neutral-500">
              {writeMode ? `撰写 ${bar.completed} / ${bar.total}` : started ? `读取 ${bar.completed} / ${bar.total}` : "读取 —"}
            </span>
          </div>
        </div>
          <div className="relative min-h-0 flex-1">
            {state.liveArtifact ? (
              <>
                <div ref={previewRef} className="h-full overflow-y-auto px-4 py-4"><StreamingMarkdownView content={smoothArtifact} figureMap={figureMap} /></div>
                {!follow ? (
                  /* 回到底部按钮：与对话区同款（底部居中悬浮、圆形描边、平滑滚动） */
                  <button
                    type="button"
                    onClick={scrollToBottom}
                    aria-label="滚动到底部"
                    className="absolute bottom-3 left-1/2 z-20 flex size-7 -translate-x-1/2 items-center justify-center rounded-full border border-neutral-200/70 bg-white text-neutral-700 shadow-sm transition-colors hover:bg-neutral-100 hover:text-neutral-900"
                  >
                    <ArrowDown size={16} />
                  </button>
                ) : null}
              </>
            ) : (
              <div className="flex h-full items-center justify-center px-6 text-center text-[12px] text-neutral-300">读取完成后，正文会在这里逐节出现</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
