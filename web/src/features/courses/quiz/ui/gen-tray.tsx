"use client";

import { Check, Loader2, Sparkles, X } from "lucide-react";

import { cn } from "@/lib/utils";
import { genSteps, type QuizGenRequest } from "./gen-plan";

export type GenRun = {
  request: QuizGenRequest;
  step: number;
  done: boolean;
  /** 接口返回后的真实结果；未完成时为空 */
  result?: { added: number; skipped: number; chapterTitle: string; questionIds?: number[] };
};

/** 出题过程条：点「生成 N 题」后在头部下方逐步展开，完成后收成一条结果。 */
export function GenTray({
  run,
  onDismiss,
  onReveal,
}: {
  run: GenRun;
  onDismiss: () => void;
  onReveal: () => void;
}) {
  const steps = genSteps(run.request);
  const added = run.result?.added ?? run.request.count;
  const skipped = run.result?.skipped ?? 0;

  return (
    <div className="shrink-0 bg-white px-5 pb-3 pt-3 sm:px-6">
      <div className="rounded-xl border-[0.5px] border-[#eadfce] bg-[#faf7f0] px-3.5 py-3 shadow-[0_1px_2px_rgba(90,70,40,0.04)] motion-safe:animate-[quiz-enter_200ms_cubic-bezier(0.22,1,0.36,1)_both]">
        <p className="sr-only" aria-live="polite">
          {run.done
            ? `「${run.result?.chapterTitle ?? run.request.chapterTitle}」加入 ${added} 道题`
            : `正在为「${run.request.chapterTitle}」生成 ${run.request.count} 题，第 ${run.step + 1} 步，共 ${steps.length} 步：${steps[run.step]?.label ?? ""}`}
        </p>

        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[#f1e8d8] text-[#b08850]">
            <Sparkles size={16} />
          </span>

          <div className="min-w-0 flex-1">
            {run.done ? (
              <>
                <p className="truncate text-[12.5px] font-medium leading-[18px] text-[#3f3324]">
                  「{run.result?.chapterTitle ?? run.request.chapterTitle}」加入 {added} 道题
                </p>
                {skipped > 0 && (
                  <p className="mt-0.5 truncate text-[11px] leading-4 text-[#8a7a63]">
                    （跳过 {skipped} 道重复题）
                  </p>
                )}
              </>
            ) : (
              <p className="truncate text-[12.5px] font-medium leading-[18px] text-[#3f3324]">
                正在生成 {run.request.count} 道题
              </p>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {run.done ? (
              <>
                <button
                  type="button"
                  onClick={onReveal}
                  className="inline-flex h-8 items-center rounded-lg bg-[#4a3d2b] px-3 text-[12px] font-medium text-[#fdfaf4] transition-colors hover:bg-[#3f3324]"
                >
                  查看
                </button>
                <button
                  type="button"
                  aria-label="收起生成结果"
                  onClick={onDismiss}
                  className="flex size-7 shrink-0 items-center justify-center rounded-md text-[#a39075] transition-colors hover:bg-[#f1e8d8] hover:text-[#5a4a33]"
                >
                  <X size={13} />
                </button>
              </>
            ) : (
              <span className="flex items-center gap-[3px]" aria-hidden>
                {steps.map((s, i) => (
                  <i
                    key={s.label}
                    className={cn(
                      "h-[3px] w-2.5 rounded-full transition-colors duration-300",
                      i < run.step ? "bg-[#b08850]" : i === run.step ? "bg-[#d9bf94]" : "bg-[#e5dccd]",
                    )}
                  />
                ))}
              </span>
            )}
          </div>
        </div>

        <div
          aria-hidden={run.done}
          className={cn(
            "grid transition-[grid-template-rows,opacity] duration-300 ease-out",
            run.done ? "grid-rows-[0fr] opacity-0" : "grid-rows-[1fr] opacity-100",
          )}
        >
          <div className="min-h-0 overflow-hidden">
            <ol className="ml-12 mt-2.5">
              {steps.slice(0, run.step + 1).map((s, i) => {
                const stepDone = i < run.step;
                return (
                  <li
                    key={s.label}
                    className="grid motion-safe:animate-[quiz-gen-row_380ms_cubic-bezier(0.22,1,0.36,1)_both]"
                  >
                    <div className={cn("min-h-0 overflow-hidden", i > 0 && "pt-1.5")}>
                      <div className="flex items-center gap-1.5 text-[11.5px] leading-4">
                        {stepDone ? (
                          <Check
                            size={12}
                            className="shrink-0 text-emerald-500 motion-safe:animate-[quiz-icon-pop_220ms_cubic-bezier(0.34,1.56,0.64,1)]"
                          />
                        ) : (
                          <Loader2 size={12} className="shrink-0 animate-spin text-neutral-400" />
                        )}
                        <span className="min-w-0 truncate text-neutral-800">{s.label}</span>
                        {stepDone && (
                          <span className="ml-auto shrink-0 text-[11.5px] tabular-nums text-neutral-600 motion-safe:animate-[quiz-detail-in_260ms_cubic-bezier(0.22,1,0.36,1)_both]">
                            {s.detail}
                          </span>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
        </div>
      </div>
    </div>
  );
}
