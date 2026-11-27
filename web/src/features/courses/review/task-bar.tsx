"use client";

import { Loader2, Square } from "lucide-react";
import { cn } from "@/lib/utils";
import { type ReviewState } from "@/features/courses/review/use-review";

const STAGE_TEXT: Record<ReviewState["stage"], string> = { parse: "读取课件中", plan: "合并去重中", write: "撰写小节中", commit: "提交生成结果中" };

/**
 * 课件生成任务条（双挂载：对话面板头 / 空课程中区占位卡，同一组件）：
 * 批量进度摘要 + 当前小节；发起 / 观战都带停止钮（走「确认停止」流程，用户不一定停在发起窗口那个界面）。
 */
export function ReviewTaskBar({ state, onStop, className }: { state: ReviewState; onStop?: () => void; className?: string }) {
  if (state.phase === "idle") return null;
  const line = state.stopping ? "正在停止…" : state.currentSection ? `正在写「${state.currentSection}」` : STAGE_TEXT[state.stage];
  const counter = state.progress.total > 0 ? `${state.progress.completed} / ${state.progress.total}` : null;
  return (
    <div className={cn("flex shrink-0 items-center gap-2 border-b border-border-subtle bg-neutral-50/60 px-3 py-1.5", className)}>
      <Loader2 className="size-3.5 shrink-0 animate-spin text-pink-500" />
      <span className="min-w-0 flex-1 truncate text-[12px] text-neutral-600">
        <span className="font-medium text-neutral-700">课件生成{state.files.length ? ` · ${state.files.length} 个课件` : ""}</span>
        <span className="mx-1.5 text-neutral-300">·</span>
        {line}
        {counter ? <span className="ml-1.5 text-[11px] tabular-nums text-neutral-400">{counter}</span> : null}
      </span>
      {onStop && state.stoppable ? (
        <button
          type="button"
          onClick={onStop}
          aria-label="停止生成"
          className="flex size-6 shrink-0 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-700"
        >
          <Square className="size-3" />
        </button>
      ) : null}
    </div>
  );
}
