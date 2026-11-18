"use client";

import { BookOpen, Check, Clock, Download, RotateCw, Undo2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { ProgressDots } from "../agent-ui";
import type { DemoCourse } from "../../demo-data";
import { findPoint } from "../../demo-data";
import { nextDueLabel } from "../../mastery";

type Rating = "remember" | "fuzzy" | "forget";

const pill = "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] leading-4";
const iconBtn =
  "flex h-8 w-8 items-center justify-center rounded-lg border border-neutral-200 bg-white text-neutral-500 transition-all duration-300 hover:border-neutral-300 hover:text-neutral-900 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-35";

function ratingColor(r: Rating) {
  return r === "remember" ? "bg-emerald-500" : r === "fuzzy" ? "bg-amber-400" : "bg-red-400";
}

export function ReviewPane({
  course,
  onOpen,
  onActive,
  onQuizWrong,
}: {
  course: DemoCourse;
  onOpen: (id: string) => void;
  onActive: (id: string) => void;
  onQuizWrong: (questionId: string) => void;
}) {
  const queue = course.review;
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [score, setScore] = useState({ remember: 0, fuzzy: 0, forget: 0 });
  const [history, setHistory] = useState<Rating[]>([]);
  const [rememberStreak, setRememberStreak] = useState<Record<string, number>>({});
  const [lastRated, setLastRated] = useState<{ title: string; due: string } | null>(null);

  const item = queue[index];
  const card = item ? findPoint(course, item.pointId)?.point : undefined;
  const finished = !item || !card;

  function rate(kind: Rating) {
    if (!card) return;
    const streak = kind === "remember" ? (rememberStreak[card.id] ?? 0) + 1 : rememberStreak[card.id] ?? 0;
    setScore((old) => ({ ...old, [kind]: old[kind] + 1 }));
    setHistory((old) => [...old, kind]);
    setRememberStreak((old) => ({ ...old, [card.id]: streak }));
    setLastRated({ title: card.title, due: nextDueLabel(kind, kind === "remember" ? streak : 0) });
    setIndex((i) => i + 1);
    setFlipped(false);
    // 右栏原文对照跟随下一张卡；不切页签，复习节奏不中断
    const nextItem = queue[index + 1];
    if (nextItem) onActive(nextItem.pointId);
  }

  function undo() {
    const last = history[history.length - 1];
    if (!last) return;
    const backIndex = index - 1;
    const backItem = queue[backIndex];
    setHistory((old) => old.slice(0, -1));
    setScore((old) => ({ ...old, [last]: Math.max(0, old[last] - 1) }));
    if (backItem && last === "remember") {
      setRememberStreak((old) => ({ ...old, [backItem.pointId]: Math.max(0, (old[backItem.pointId] ?? 0) - 1) }));
    }
    setLastRated(null);
    setIndex(backIndex);
    setFlipped(false);
  }

  function restart() {
    setIndex(0);
    setFlipped(false);
    setScore({ remember: 0, fuzzy: 0, forget: 0 });
    setHistory([]);
    setRememberStreak({});
    setLastRated(null);
    if (queue[0]) onActive(queue[0].pointId);
  }

  // 键盘：空格翻面，1/2/3 = 忘记/模糊/记得（输入框内不拦截）
  const rateRef = useRef(rate);
  rateRef.current = rate;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (e.key === " ") {
        e.preventDefault();
        setFlipped((v) => !v);
      } else if (flipped && (e.key === "1" || e.key === "2" || e.key === "3")) {
        e.preventDefault();
        rateRef.current(e.key === "1" ? "forget" : e.key === "2" ? "fuzzy" : "remember");
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [flipped]);

  return (
    <div className="flex h-full flex-col px-6 py-5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <ProgressDots
            total={queue.length}
            index={index}
            colors={queue.map((_, i) => (i < history.length ? ratingColor(history[i]) : ""))}
            className="flex-1"
          />
          <span className="shrink-0 text-[10px] tabular-nums text-neutral-400">
            {Math.min(index, queue.length)}/{queue.length}
          </span>
        </div>
        <TooltipProvider delay={300}>
          <div className="flex items-center gap-1">
            {!finished && card ? (
              <Tooltip>
                <TooltipTrigger render={<button type="button" aria-label="打开知识卡" className={iconBtn} onClick={() => onOpen(card.id)} />}>
                  <BookOpen className="h-4 w-4" />
                </TooltipTrigger>
                <TooltipContent>打开知识卡</TooltipContent>
              </Tooltip>
            ) : null}
            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    aria-label="撤销上一次评分"
                    className={iconBtn}
                    disabled={history.length === 0}
                    onClick={undo}
                  />
                }
              >
                <Undo2 className="h-4 w-4" />
              </TooltipTrigger>
              <TooltipContent>撤销上一次评分</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger render={<button type="button" aria-label="导出 Anki" className={iconBtn} onClick={() => toast.info("演示环境：Anki 导出暂未接入")} />}>
                <Download className="h-4 w-4" />
              </TooltipTrigger>
              <TooltipContent>导出 Anki</TooltipContent>
            </Tooltip>
          </div>
        </TooltipProvider>
      </div>

      {finished ? (
        <div className="flex flex-1 items-center justify-center pb-6">
          <div className="w-full max-w-[560px] rounded-2xl border border-emerald-200 bg-emerald-50/60 px-6 py-12 text-center">
            <span className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
              <Check className="h-5 w-5" />
            </span>
            <p className="mt-3 text-[15px] font-medium text-emerald-800">本轮完成</p>
            <div className="mt-3 flex items-center justify-center gap-2 text-[11px]">
              <span className="rounded-md bg-white px-2 py-1 text-emerald-700">记得 {score.remember}</span>
              <span className="rounded-md bg-white px-2 py-1 text-amber-700">模糊 {score.fuzzy}</span>
              <span className="rounded-md bg-white px-2 py-1 text-red-600">忘记 {score.forget}</span>
            </div>
            <button type="button" onClick={restart} className={cn(iconBtn, "mt-5 h-9 gap-1.5 px-3 text-[12px]")}>
              <Undo2 className="h-3.5 w-3.5" />
              再来一轮
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-1 items-center justify-center pb-6">
          <div className="w-full max-w-[560px]">
            {lastRated ? (
              <p className="mb-2 flex items-center justify-center gap-1 text-[11px] text-neutral-400">
                <Clock className="h-3 w-3" />
                {lastRated.due}
                <span className="max-w-[160px] truncate text-neutral-500">「{lastRated.title}」</span>
              </p>
            ) : null}

            <div
              role="button"
              tabIndex={0}
              onClick={() => setFlipped((v) => !v)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  setFlipped((v) => !v);
                }
              }}
              className="group relative mt-0 flex min-h-[264px] w-full cursor-pointer flex-col items-center justify-center rounded-2xl border border-neutral-200 bg-white px-6 py-8 text-center transition-all duration-300 hover:-translate-y-0.5 hover:border-neutral-300 hover:shadow-[0_6px_20px_#0000000d]"
            >
              <RotateCw className="absolute right-3 top-3 h-3.5 w-3.5 text-neutral-300 transition-colors duration-300 group-hover:text-neutral-500" />
              {!flipped ? (
                <>
                  {item?.wrongQuestionId ? (
                    <span className={cn(pill, "mb-3 border border-red-200 bg-red-50 text-red-600")}>
                      <X className="h-3 w-3" />
                      错题关联
                    </span>
                  ) : null}
                  <p className="max-w-[420px] text-[19px] font-semibold leading-7 tracking-[-0.01em] text-[#171717]">
                    {card.title}
                  </p>
                  <span className="mt-6 inline-flex items-center gap-1.5 rounded-md bg-neutral-50 px-2 py-1 text-[10px] text-neutral-400">
                    <RotateCw className="h-3 w-3" />
                    翻转
                  </span>
                </>
              ) : (
                <span className="block w-full max-w-[440px] text-left">
                  <span className="block text-[13px] leading-6 text-[#262626]">{card.oneLiner}</span>
                  <span className="mt-2.5 block space-y-1.5">
                    {card.bullets.map((b) => (
                      <span key={b} className="flex items-start gap-2 text-[12px] leading-5 text-neutral-600">
                        <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-neutral-400" />
                        {b}
                      </span>
                    ))}
                  </span>
                  <span className="mt-3 inline-flex items-center gap-1 rounded-md bg-neutral-50 px-2 py-1 text-[10px] text-neutral-500">
                    P.{card.source.page}
                  </span>
                </span>
              )}
            </div>

            <div className="mt-3 flex min-h-8 items-center justify-center gap-2">
              {!flipped ? (
                item?.wrongQuestionId ? (
                  <button
                    type="button"
                    onClick={() => onQuizWrong(item.wrongQuestionId!)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 text-[12px] font-medium text-red-600 transition-all duration-300 hover:bg-red-100 active:translate-y-px"
                  >
                    <X className="h-3.5 w-3.5" />
                    去重做本题
                  </button>
                ) : null
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => rate("forget")}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 text-[12px] font-medium text-red-600 transition-all duration-300 hover:bg-red-100 active:translate-y-px"
                  >
                    <span className="rounded border border-red-300 bg-white px-1 text-[9px] leading-3">1</span>
                    忘记
                  </button>
                  <button
                    type="button"
                    onClick={() => rate("fuzzy")}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 text-[12px] font-medium text-amber-700 transition-all duration-300 hover:bg-amber-100 active:translate-y-px"
                  >
                    <span className="rounded border border-amber-300 bg-white px-1 text-[9px] leading-3">2</span>
                    模糊
                  </button>
                  <button
                    type="button"
                    onClick={() => rate("remember")}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-[12px] font-medium text-emerald-700 transition-all duration-300 hover:bg-emerald-100 active:translate-y-px"
                  >
                    <span className="rounded border border-emerald-300 bg-white px-1 text-[9px] leading-3">3</span>
                    记得
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
