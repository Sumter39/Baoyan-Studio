"use client";

import {
  ArrowRight,
  BookOpen,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Flame,
  Lock,
  RotateCw,
} from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Ring } from "../agent-ui";
import type { DemoCourse, MasteryState } from "../../demo-data";
import { demoStudy } from "../../demo-data";

const GATE = 0.8;
const weekLabels = ["一", "二", "三", "四", "五", "六", "日"];

function dotClass(m: MasteryState) {
  return m === "mastered" ? "bg-emerald-500" : m === "learning" ? "bg-amber-400" : "bg-neutral-300";
}

/**
 * 主页场景 = DeepTutor 式 Mastery Path：继续学习 hero + 掌握脊线。
 * 章节点是进度环（环心即百分比），门槛/锁只用图标表达；知识点挂成彩色点条，点击进卡。
 */
export function HomeScene({
  course,
  masteryMap,
  dueCount,
  wrongCount,
  next,
  activePointId,
  onOpenPoint,
  onReview,
  onQuizWrong,
}: {
  course: DemoCourse;
  masteryMap: Record<string, MasteryState>;
  /** 待复习 / 错题计数 */
  dueCount: number;
  wrongCount: number;
  /** 继续学习目标（第一个未掌握知识点） */
  next: { pointId: string; pointTitle: string; chapterTitle: string; mastered: number; total: number };
  /** 当前聚焦的知识点：所在章节点高亮 */
  activePointId: string | null;
  onOpenPoint: (id: string) => void;
  onReview: () => void;
  onQuizWrong: () => void;
}) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set([course.chapters[0]?.id]));
  const percent = next.total ? Math.round((next.mastered / next.total) * 100) : 0;

  function gateOf(chapter: DemoCourse["chapters"][number]) {
    const points = chapter.sections.flatMap((s) => s.points);
    const done = points.filter((p) => masteryMap[p.id] === "mastered").length;
    return { done, total: points.length, met: points.length > 0 && done / points.length >= GATE };
  }
  // 第 i 章是否被上一章门槛锁住（锁练习节奏，不锁浏览）
  function lockedAt(i: number) {
    return i > 0 && !gateOf(course.chapters[i - 1]).met;
  }

  function toggle(id: string) {
    setExpanded((old) => {
      const n = new Set(old);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  return (
    <div className="mx-auto flex min-h-full w-full max-w-[860px] flex-col px-6 py-5">
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_248px]">
        {/* 继续学习 hero */}
        <button
          type="button"
          onClick={() => onOpenPoint(next.pointId)}
          className="group relative flex min-h-[112px] items-center gap-4 overflow-hidden rounded-2xl bg-neutral-900 px-5 py-4 text-left text-white transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[0_8px_24px_#0000001f]"
        >
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/10">
            <BookOpen className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[11px] text-white/50">{next.chapterTitle}</span>
            <span className="mt-1 block truncate text-[16px] font-medium leading-6">{next.pointTitle}</span>
            <span className="mt-2.5 flex items-center gap-2">
              <span className="h-1 w-32 overflow-hidden rounded-full bg-white/15">
                <span
                  className="block h-full rounded-full bg-emerald-400 transition-[width] duration-500"
                  style={{ width: `${percent}%` }}
                />
              </span>
              <span className="text-[10px] tabular-nums text-white/50">
                {next.mastered}/{next.total}
              </span>
            </span>
          </span>
          <span
            aria-hidden
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/5 transition-all duration-300 group-hover:border-white group-hover:bg-white group-hover:text-neutral-900"
          >
            <ArrowRight className="h-4 w-4" />
          </span>
        </button>

        {/* 今日 */}
        <div className="flex flex-col rounded-2xl border border-neutral-200 bg-white px-4 py-3">
          <div className="mt-1.5 flex flex-1 flex-col justify-center gap-0.5">
            <button
              type="button"
              onClick={onReview}
              className="group flex items-center gap-2.5 rounded-lg px-1.5 py-1.5 transition-colors duration-300 hover:bg-neutral-50"
            >
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-blue-50 text-blue-500">
                <RotateCw className="h-3.5 w-3.5" />
              </span>
              <span className="min-w-0 flex-1 text-left text-[12px] text-neutral-600 group-hover:text-neutral-900">待复习</span>
              <span className="text-[15px] font-semibold tabular-nums text-[#171717]">{dueCount}</span>
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-neutral-300 transition-transform duration-300 group-hover:translate-x-0.5 group-hover:text-neutral-600" />
            </button>
            <button
              type="button"
              onClick={onQuizWrong}
              className="group flex items-center gap-2.5 rounded-lg px-1.5 py-1.5 transition-colors duration-300 hover:bg-neutral-50"
            >
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-red-50 text-red-400">
                <CircleAlert className="h-3.5 w-3.5" />
              </span>
              <span className="min-w-0 flex-1 text-left text-[12px] text-neutral-600 group-hover:text-neutral-900">错题</span>
              <span className="text-[15px] font-semibold tabular-nums text-[#171717]">{wrongCount}</span>
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-neutral-300 transition-transform duration-300 group-hover:translate-x-0.5 group-hover:text-neutral-600" />
            </button>
          </div>
          <div className="mt-1.5 flex items-center justify-between border-t border-neutral-150 pt-2">
            <span className="inline-flex items-center gap-1 text-[11px] text-neutral-500">
              <Flame className="h-3.5 w-3.5 text-orange-400" />
              <span className="font-semibold tabular-nums text-[#171717]">{demoStudy.streak}</span>
              天
            </span>
            <div className="flex items-end gap-1">
              {demoStudy.weekHeat.map((n, i) => (
                <span key={i} className="flex flex-col items-center gap-0.5">
                  <span
                    className={cn(
                      "h-1.5 w-1.5 rounded-full",
                      n > 0 ? "bg-blue-400" : "bg-neutral-200",
                    )}
                  />
                  <span className="text-[9px] leading-3 text-neutral-300">{weekLabels[i]}</span>
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* 掌握脊线：章 = 进度环节点，环心即掌握百分比；门槛/锁只用图标 */}
      <h2 className="mt-7 text-[13px] font-semibold text-[#171717]">掌握路径</h2>
      <div className="relative mt-3">
        <span aria-hidden className="absolute bottom-5 left-[20px] top-5 w-px bg-neutral-200" />
        <div className="space-y-1">
          {course.chapters.map((chapter, i) => {
            const gate = gateOf(chapter);
            const locked = lockedAt(i);
            const on = expanded.has(chapter.id);
            const pct = Math.round((gate.done / Math.max(1, gate.total)) * 100);
            const active =
              !!activePointId && chapter.sections.some((s) => s.points.some((p) => p.id === activePointId));
            return (
              <div key={chapter.id} className="relative">
                <div className="relative z-10 flex items-center gap-3 rounded-xl py-1.5 pr-2 transition-colors duration-300 hover:bg-white/60">
                  <Ring percent={gate.total ? gate.done / gate.total : 0} size={40} stroke={3.5} className="rounded-full bg-white">
                    <span
                      className={cn(
                        "text-[9px] font-semibold tabular-nums",
                        gate.done === gate.total ? "text-emerald-600" : "text-neutral-700",
                      )}
                    >
                      {pct}
                    </span>
                  </Ring>
                  <button
                    type="button"
                    aria-expanded={on}
                    onClick={() => toggle(chapter.id)}
                    className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                  >
                    <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-[#262626]">
                      {chapter.title}
                    </span>
                    <ChevronRight
                      className={cn(
                        "h-3.5 w-3.5 shrink-0 text-neutral-300 transition-transform duration-300",
                        on && "rotate-90 text-neutral-500",
                      )}
                    />
                  </button>
                  {gate.met ? (
                    <TooltipProvider delay={300}>
                      <Tooltip>
                        <TooltipTrigger
                          render={
                            <span className="inline-flex shrink-0 cursor-default items-center rounded-md bg-emerald-50 p-1 text-emerald-600" />
                          }
                        >
                          <CircleCheck className="h-3.5 w-3.5" />
                        </TooltipTrigger>
                        <TooltipContent>掌握度达 {GATE * 100}%，已过门槛</TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  ) : locked ? (
                    <TooltipProvider delay={300}>
                      <Tooltip>
                        <TooltipTrigger
                          render={
                            <span className="inline-flex shrink-0 cursor-default items-center rounded-md bg-neutral-100 p-1 text-neutral-400" />
                          }
                        >
                          <Lock className="h-3.5 w-3.5" />
                        </TooltipTrigger>
                        <TooltipContent>上一章达 {GATE * 100}% 解锁练习</TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  ) : null}
                  <span
                    className={cn(
                      "w-8 shrink-0 text-right text-[10px] tabular-nums",
                      gate.done === gate.total && gate.total > 0 ? "text-emerald-600" : "text-neutral-400",
                    )}
                  >
                    {gate.done}/{gate.total}
                  </span>
                </div>
                {active && !on ? (
                  <span
                    aria-hidden
                    className="absolute -left-[3px] top-1/2 z-10 h-2 w-2 -translate-y-1/2 rounded-full bg-neutral-900 ring-2 ring-white"
                  />
                ) : null}

                {/* 章内知识点：彩色点条，点色即掌握态 */}
                {on ? (
                  <div className="relative z-10 mb-1.5 ml-[52px] mt-1 flex flex-wrap gap-1">
                    {chapter.sections.flatMap((s) => s.points).map((point) => {
                      const m = masteryMap[point.id] ?? "new";
                      return (
                        <button
                          key={point.id}
                          type="button"
                          onClick={() => onOpenPoint(point.id)}
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-full border px-2 py-1 text-left text-[11px] leading-4 transition-all duration-300",
                            point.id === activePointId
                              ? "border-neutral-300 bg-white shadow-[0_1px_3px_#0000001a]"
                              : "border-transparent hover:bg-white hover:shadow-[0_1px_2px_#0000000f]",
                          )}
                        >
                          <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", dotClass(m))} />
                          {point.title}
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
