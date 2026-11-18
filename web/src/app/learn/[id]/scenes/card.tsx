"use client";

import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  ClipboardList,
  CornerDownRight,
  FileText,
  MessageCircle,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { DemoPoint } from "../../demo-data";

const iconBtn =
  "flex h-8 w-8 items-center justify-center rounded-lg border border-neutral-200 bg-white text-neutral-500 transition-all duration-300 hover:border-neutral-300 hover:text-neutral-900 active:translate-y-px";

/** 知识卡：一句话主张 + 要点；掌握态/追问/自测全部图标化，不占文字 */
export function CardPane({
  point,
  sectionTitle,
  siblings,
  prereq,
  extraNotes,
  mastery,
  masteryBasis,
  onOpenPoint,
  onToggleMastered,
  onPrev,
  onNext,
  prevTitle,
  nextTitle,
  onAsk,
  onQuiz,
}: {
  point: DemoPoint;
  sectionTitle: string;
  siblings: DemoPoint[];
  prereq: DemoPoint | null;
  /** 问答页沉淀下来的补充要点 */
  extraNotes: string[];
  mastery: boolean;
  masteryBasis: string;
  onOpenPoint: (id: string) => void;
  onToggleMastered: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  prevTitle?: string;
  nextTitle?: string;
  onAsk: () => void;
  onQuiz?: () => void;
}) {
  return (
    <div className="mx-auto flex min-h-full w-full max-w-[680px] flex-col px-6 py-5">
      <div className="min-h-4 flex-1" />

      <div className="flex items-center gap-2">
        <span className="text-[11px] text-neutral-400">{sectionTitle}</span>
        <TooltipProvider delay={300}>
          <div className="ml-auto flex items-center gap-1">
            {onQuiz ? (
              <Tooltip>
                <TooltipTrigger render={<button type="button" aria-label="自测本卡" className={iconBtn} onClick={onQuiz} />}>
                  <ClipboardList className="h-4 w-4" />
                </TooltipTrigger>
                <TooltipContent>自测本卡</TooltipContent>
              </Tooltip>
            ) : null}
            <Tooltip>
              <TooltipTrigger render={<button type="button" aria-label="追问" className={iconBtn} onClick={onAsk} />}>
                <MessageCircle className="h-4 w-4" />
              </TooltipTrigger>
              <TooltipContent>去问答追问</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    aria-label={mastery ? "取消掌握" : "标记掌握"}
                    onClick={onToggleMastered}
                    className={cn(
                      "flex h-8 w-8 items-center justify-center rounded-lg border transition-all duration-300 active:translate-y-px",
                      mastery
                        ? "border-emerald-200 bg-emerald-50 text-emerald-600 hover:bg-emerald-100"
                        : "border-neutral-200 bg-white text-neutral-400 hover:border-emerald-300 hover:text-emerald-600",
                    )}
                  />
                }
              >
                <CircleCheck className="h-4 w-4" />
              </TooltipTrigger>
              <TooltipContent side="left">{mastery ? `已掌握 · ${masteryBasis}` : masteryBasis}</TooltipContent>
            </Tooltip>
          </div>
        </TooltipProvider>
      </div>

      <h2 className="mt-2 text-[21px] font-semibold leading-7 tracking-[-0.01em] text-[#171717]">
        {point.title}
      </h2>

      <p className="mt-3 text-[15px] font-medium leading-7 text-neutral-800">{point.oneLiner}</p>

      <ul className="mt-4 space-y-2">
        {point.bullets.map((b) => (
          <li key={b} className="flex items-start gap-2.5 text-[13px] leading-6 text-neutral-700">
            <span className="mt-[9px] h-1 w-1 shrink-0 rounded-full bg-neutral-400" />
            {b}
          </li>
        ))}
        {extraNotes.map((n) => (
          <li key={n} className="flex items-start gap-2.5 text-[13px] leading-6 text-neutral-700">
            <span className="mt-1 shrink-0 rounded bg-sky-50 px-1 text-[10px] leading-4 text-sky-600">
              沉淀
            </span>
            {n}
          </li>
        ))}
      </ul>

      {/* 易混 / 前置 / 出处：一行语义 chips */}
      <div className="mt-4 flex flex-wrap items-center gap-1.5">
        <TooltipProvider delay={300}>
          <Tooltip>
            <TooltipTrigger
              render={
                <span className="inline-flex max-w-full cursor-default items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1.5 text-[11px] leading-4 text-amber-800" />
              }
            >
              <AlertTriangle className="h-3 w-3 shrink-0" />
              <span className="min-w-0 truncate">{point.confuse}</span>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="max-w-[280px]">
              易混：{point.confuse}
            </TooltipContent>
          </Tooltip>
          {prereq ? (
            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    onClick={() => onOpenPoint(prereq.id)}
                    className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-neutral-50 px-2.5 py-1.5 text-[11px] leading-4 text-neutral-600 transition-colors duration-300 hover:bg-neutral-100 hover:text-neutral-900"
                  />
                }
              >
                <CornerDownRight className="h-3 w-3 shrink-0" />
                <span className="min-w-0 truncate">{prereq.title}</span>
              </TooltipTrigger>
              <TooltipContent side="bottom">前置：跳转 {prereq.title}</TooltipContent>
            </Tooltip>
          ) : null}
        </TooltipProvider>
      </div>

      {siblings.length ? (
        <div className="mt-3 flex flex-wrap items-center gap-1">
          {siblings.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => onOpenPoint(s.id)}
              className="rounded-full px-2 py-1 text-[11px] text-neutral-400 transition-colors duration-300 hover:bg-neutral-50 hover:text-neutral-800"
            >
              {s.title}
            </button>
          ))}
        </div>
      ) : null}

      <div className="min-h-4 flex-1" />

      <div className="flex items-center gap-1.5 border-t border-neutral-150 pt-3">
        <span className="inline-flex items-center gap-1 rounded-md bg-neutral-50 px-2 py-1 text-[10px] tabular-nums text-neutral-400">
          <FileText className="h-3 w-3" />
          P.{point.source.page}
        </span>
        <TooltipProvider delay={300}>
          <div className="ml-auto flex items-center gap-1.5">
            <Tooltip>
              <TooltipTrigger
                render={
                  onPrev ? (
                    <button type="button" className={cn(iconBtn, "h-7 w-7 rounded-md")} onClick={onPrev} />
                  ) : (
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-md text-neutral-200">
                      <ChevronLeft className="h-4 w-4" />
                    </span>
                  )
                }
              >
                <ChevronLeft className="h-4 w-4" />
              </TooltipTrigger>
              <TooltipContent>{prevTitle ? `← ${prevTitle}` : "已是第一张"}</TooltipContent>
            </Tooltip>
            <span className="flex items-center gap-0.5 text-neutral-300">
              <kbd className="rounded border border-neutral-200 bg-white px-1 py-px text-[9px] leading-3">←</kbd>
              <kbd className="rounded border border-neutral-200 bg-white px-1 py-px text-[9px] leading-3">→</kbd>
            </span>
            <Tooltip>
              <TooltipTrigger
                render={
                  onNext ? (
                    <button type="button" className={cn(iconBtn, "h-7 w-7 rounded-md")} onClick={onNext} />
                  ) : (
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-md text-neutral-200">
                      <ChevronRight className="h-4 w-4" />
                    </span>
                  )
                }
              >
                <ChevronRight className="h-4 w-4" />
              </TooltipTrigger>
              <TooltipContent>{nextTitle ? `${nextTitle} →` : "已是最后一张"}</TooltipContent>
            </Tooltip>
          </div>
        </TooltipProvider>
      </div>
    </div>
  );
}
