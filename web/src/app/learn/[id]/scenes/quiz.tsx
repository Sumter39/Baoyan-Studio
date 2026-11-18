"use client";

import { BookOpen, Check, ChevronLeft, ChevronRight, FileText, ListChecks, RotateCcw, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { ProgressDots } from "../agent-ui";
import type { DemoAttempt, DemoCourse, DemoQuestion } from "../../demo-data";
import { findPoint, wrongQuestions } from "../../demo-data";
import { fillMatch, multiMatch, optionLetters, weightedQuizOrder } from "../../mastery";

export type QuizMode = "points" | "wrong";

const iconBtn =
  "flex h-8 w-8 items-center justify-center rounded-lg border border-neutral-200 bg-white text-neutral-500 transition-all duration-300 hover:border-neutral-300 hover:text-neutral-900 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-35";
const btnGhost =
  "inline-flex h-8 items-center gap-1.5 rounded-lg border border-neutral-200 bg-white px-3 text-[12px] text-neutral-600 transition-all duration-300 hover:border-neutral-300 hover:text-neutral-900 active:translate-y-px";
const btnPrimary =
  "inline-flex h-8 items-center gap-1.5 rounded-lg bg-neutral-900 px-3 text-[12px] font-medium text-white transition-all duration-300 hover:bg-neutral-800 active:translate-y-px";

type ResultKind = "correct" | "wrong" | "revealed";

export function QuizPane({
  course,
  mode,
  onModeChange,
  focusQuestionId,
  attempts,
  onRecord,
  onOpenPoint,
  onActive,
}: {
  course: DemoCourse;
  mode: QuizMode;
  onModeChange: (mode: QuizMode) => void;
  /** 从复习页「去重做」跳入时定位到指定错题 */
  focusQuestionId: string | null;
  attempts: DemoAttempt[];
  onRecord: (questionId: string, correct: boolean) => void;
  onOpenPoint: (id: string) => void;
  onActive: (id: string) => void;
}) {
  const wrong = useMemo(() => wrongQuestions(course.questions, attempts), [course.questions, attempts]);
  const list = useMemo(
    () => (mode === "points" ? weightedQuizOrder(course) : wrong),
    [mode, course, wrong],
  );
  const listRef = useRef(list);
  listRef.current = list;

  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState<number[]>([]);
  const [text, setText] = useState("");
  const [active, setActive] = useState(-1);
  const [result, setResult] = useState<ResultKind | null>(null);

  // 模式切换或指定错题跳入时重置作答状态
  useEffect(() => {
    setIndex(0);
    setPicked([]);
    setText("");
    setActive(-1);
    setResult(null);
  }, [mode]);

  useEffect(() => {
    if (!focusQuestionId) return;
    const i = listRef.current.findIndex((q) => q.id === focusQuestionId);
    if (i >= 0) setIndex(i);
    setPicked([]);
    setText("");
    setActive(-1);
    setResult(null);
  }, [focusQuestionId]);

  const question: DemoQuestion | undefined = list[Math.min(index, list.length - 1)];
  const point = question ? findPoint(course, question.pointId)?.point : undefined;
  const options = question?.options ?? [];
  // 每题最近一次作答的对错直接画在进度点上
  const attemptColors = useMemo(
    () =>
      list.map((q) => {
        const mine = attempts.filter((x) => x.questionId === q.id);
        return mine.length ? (mine[mine.length - 1].correct ? "bg-emerald-500" : "bg-red-400") : "";
      }),
    [list, attempts],
  );

  function resetAnswer() {
    setPicked([]);
    setText("");
    setActive(-1);
    setResult(null);
  }

  function goto(i: number) {
    setIndex(i);
    resetAnswer();
  }

  function togglePick(i: number) {
    if (result || !question) return;
    setPicked((old) => {
      if (question.type === "单选") return [i];
      return old.includes(i) ? old.filter((x) => x !== i) : [...old, i];
    });
  }

  function submit() {
    if (!question || result) return;
    let correct = false;
    if (question.type === "单选") correct = picked[0] === question.answer;
    else if (question.type === "多选") correct = multiMatch(picked, Array.isArray(question.answer) ? question.answer : []);
    else if (question.type === "填空") correct = fillMatch(text, question.keywords ?? []);
    else {
      // 简答不自动判分：先看参考要点，再自评
      setResult("revealed");
      return;
    }
    setResult(correct ? "correct" : "wrong");
    onRecord(question.id, correct);
    onActive(question.pointId);
  }

  function selfJudge(correct: boolean) {
    if (!question) return;
    setResult(correct ? "correct" : "wrong");
    onRecord(question.id, correct);
    onActive(question.pointId);
  }

  // 键盘：↑↓ 选选项，空格勾选，Enter 确认（statement-chat 同模式）
  function onKey(e: React.KeyboardEvent) {
    if (!question || result) return;
    if (question.type !== "单选" && question.type !== "多选") return;
    if (options.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, options.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === " " && active >= 0) {
      e.preventDefault();
      togglePick(active);
    } else if (e.key === "Enter" && active >= 0) {
      e.preventDefault();
      if (question.type === "单选") {
        if (picked.includes(active)) submit();
        else togglePick(active);
      } else if (picked.length > 0) {
        submit();
      }
    }
  }

  if (!question || !point) {
    return (
      <div className="mx-auto flex w-full max-w-[680px] flex-col items-center gap-2 px-6 py-16 text-neutral-300">
        <Check className="h-8 w-8" />
        <p className="text-[12px] text-neutral-400">错题清空了，去「按知识点出题」继续练</p>
        <button type="button" onClick={() => onModeChange("points")} className={cn(btnGhost, "mt-2")}>
          <ListChecks className="h-3.5 w-3.5" />
          按知识点出题
        </button>
      </div>
    );
  }

  const correctAnswerLabel =
    question.type === "单选" && typeof question.answer === "number"
      ? `${String.fromCharCode(65 + question.answer)}. ${question.options?.[question.answer]}`
      : question.type === "多选" && Array.isArray(question.answer)
        ? optionLetters(question.answer)
        : question.type === "填空"
          ? (question.keywords ?? []).join(" / ")
          : null;

  return (
    <div
      tabIndex={0}
      onKeyDown={onKey}
      className="mx-auto w-full max-w-[680px] px-6 py-5 outline-none"
    >
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-0.5 rounded-lg bg-neutral-100 p-0.5">
          <button
            type="button"
            onClick={() => onModeChange("points")}
            className={cn(
              "rounded-md px-2.5 py-1 text-[11px] transition-colors duration-300",
              mode === "points"
                ? "bg-white font-medium text-[#262626] shadow-[0_1px_2px_#0000000a]"
                : "text-neutral-500 hover:text-neutral-800",
            )}
          >
            按知识点出题
          </button>
          <button
            type="button"
            onClick={() => onModeChange("wrong")}
            className={cn(
              "inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] transition-colors duration-300",
              mode === "wrong"
                ? "bg-white font-medium text-[#262626] shadow-[0_1px_2px_#0000000a]"
                : "text-neutral-500 hover:text-neutral-800",
            )}
          >
            错题重做
            {wrong.length > 0 ? (
              <span className="rounded bg-red-50 px-1 text-[10px] text-red-500">{wrong.length}</span>
            ) : null}
          </button>
        </div>
        <span className="text-[11px] tabular-nums text-neutral-400">
          {index + 1} / {list.length}
        </span>
        <div className="ml-auto flex items-center gap-1">
          <button type="button" disabled={index === 0} onClick={() => goto(index - 1)} aria-label="上一题" className={iconBtn}>
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={index >= list.length - 1}
            onClick={() => goto(index + 1)}
            aria-label="下一题"
            className={iconBtn}
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      <ProgressDots total={list.length} index={0} colors={attemptColors} className="mt-3" />

      <h3 className="mt-3 text-[16px] font-medium leading-6 text-[#171717]">{question.stem}</h3>
      <button
        type="button"
        onClick={() => onOpenPoint(question.pointId)}
        className="mt-2 inline-flex max-w-full items-center gap-1 rounded-md bg-neutral-50 px-2 py-1 text-[11px] text-neutral-500 transition-colors duration-300 hover:bg-neutral-100 hover:text-neutral-800"
      >
        <BookOpen className="h-3 w-3 shrink-0" />
        <span className="truncate">{point.title}</span>
      </button>

      {question.type === "单选" || question.type === "多选" ? (
        <div className="mt-3 space-y-1.5">
          {options.map((opt, i) => {
            const pickedOn = picked.includes(i);
            const keyboardOn = active === i;
            return (
              <button
                key={opt}
                type="button"
                disabled={result !== null}
                onClick={() => {
                  setActive(i);
                  togglePick(i);
                }}
                className={cn(
                  "flex w-full items-start gap-2.5 rounded-xl border px-3 py-2.5 text-left text-[13px] leading-5 transition-colors duration-300",
                  pickedOn
                    ? "border-neutral-900 bg-neutral-50 font-medium text-[#171717]"
                    : keyboardOn
                      ? "border-neutral-300 bg-neutral-50 text-neutral-700"
                      : "border-neutral-200 text-neutral-700 hover:border-neutral-300 hover:bg-neutral-50",
                )}
              >
                <span
                  className={cn(
                    "flex h-5 w-5 shrink-0 items-center justify-center rounded-md border text-[11px] font-medium",
                    pickedOn ? "border-neutral-900 bg-neutral-900 text-white" : "border-neutral-200 text-neutral-500",
                  )}
                >
                  {String.fromCharCode(65 + i)}
                </span>
                <span className="min-w-0 flex-1">{opt}</span>
                {pickedOn ? <Check className="mt-0.5 h-4 w-4 shrink-0 text-neutral-500" /> : null}
              </button>
            );
          })}
          {!result ? (
            <div className="flex items-center justify-between pt-1">
              <span className="flex items-center gap-1 text-neutral-300">
                {question.type === "多选" ? (
                  <>
                    <kbd className="rounded border border-neutral-200 bg-white px-1 py-px text-[9px] leading-3 text-neutral-400">↑↓</kbd>
                    <kbd className="rounded border border-neutral-200 bg-white px-1 py-px text-[9px] leading-3 text-neutral-400">空格</kbd>
                  </>
                ) : (
                  <>
                    <kbd className="rounded border border-neutral-200 bg-white px-1 py-px text-[9px] leading-3 text-neutral-400">↑↓</kbd>
                    <kbd className="rounded border border-neutral-200 bg-white px-1 py-px text-[9px] leading-3 text-neutral-400">Enter</kbd>
                  </>
                )}
              </span>
              <button type="button" disabled={picked.length === 0} onClick={submit} className={btnPrimary}>
                提交
              </button>
            </div>
          ) : null}
        </div>
      ) : question.type === "填空" ? (
        <div className="mt-3">
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            disabled={result !== null}
            placeholder="填入答案"
            className="h-9 w-full rounded-lg border border-neutral-200 bg-white px-3 text-[13px] text-neutral-700 outline-none transition-colors duration-300 placeholder:text-neutral-400 focus:border-neutral-400 disabled:bg-neutral-50 disabled:text-neutral-500"
          />
          {!result ? (
            <div className="flex justify-end pt-1">
              <button type="button" disabled={!text.trim()} onClick={submit} className={cn(btnPrimary, "mt-1")}>
                提交
              </button>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="mt-3">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            disabled={result !== null}
            rows={4}
            placeholder="写下要点，再对答案"
            className="w-full resize-none rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-[13px] leading-6 text-neutral-700 outline-none transition-colors duration-300 placeholder:text-neutral-400 focus:border-neutral-400 disabled:bg-neutral-50 disabled:text-neutral-500"
          />
          {!result ? (
            <div className="flex justify-end pt-1">
              <button type="button" onClick={submit} className={btnGhost}>
                看参考答案
              </button>
            </div>
          ) : null}
        </div>
      )}

      {result ? (
        <div
          className={cn(
            "mt-3 rounded-xl border px-3.5 py-3 text-[12px] leading-5",
            result === "correct"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : result === "wrong"
                ? "border-red-200 bg-red-50 text-red-700"
                : "border-blue-100 bg-blue-50 text-blue-800",
          )}
        >
          <p className="flex items-center gap-1.5 font-medium">
            {result === "correct" ? (
              <>
                <Check className="h-4 w-4" />答对了
              </>
            ) : result === "wrong" ? (
              <>
                <X className="h-4 w-4" />答错了
              </>
            ) : (
              "参考答案要点"
            )}
          </p>
          {result === "wrong" && correctAnswerLabel ? (
            <p className="mt-1.5 rounded-md bg-white/70 px-2 py-1 text-[11px]">正确答案：{correctAnswerLabel}</p>
          ) : null}
          {question.keyPoints?.length ? (
            <ul className="mt-1.5 space-y-1">
              {question.keyPoints.map((k) => (
                <li key={k} className="flex items-start gap-2">
                  <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-current opacity-40" />
                  {k}
                </li>
              ))}
            </ul>
          ) : null}
          <p className="mt-1.5">{question.explanation}</p>
          {result === "revealed" ? (
            <div className="mt-2 flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => selfJudge(true)}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-emerald-200 bg-white px-2 text-[11px] text-emerald-700 transition-colors duration-300 hover:bg-emerald-50"
              >
                <Check className="h-3 w-3" />
                我答对了
              </button>
              <button
                type="button"
                onClick={() => selfJudge(false)}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-red-200 bg-white px-2 text-[11px] text-red-600 transition-colors duration-300 hover:bg-red-50"
              >
                <X className="h-3 w-3" />
                我答错了
              </button>
            </div>
          ) : null}
          <button
            type="button"
            onClick={() => onActive(question.pointId)}
            className="mt-2 inline-flex items-center gap-1 rounded-md bg-white/70 px-1.5 py-0.5 text-[10px] opacity-80 transition-colors duration-300 hover:opacity-100"
          >
            <FileText className="h-3 w-3" />
            第 {question.page} 页
          </button>
        </div>
      ) : null}

      <div className="mt-4 flex items-center gap-2 border-t border-neutral-150 pt-4">
        <button type="button" onClick={() => onOpenPoint(question.pointId)} className={btnGhost}>
          <BookOpen className="h-3.5 w-3.5" />
          知识卡
        </button>
        {mode === "wrong" ? (
          <button type="button" onClick={() => onModeChange("points")} className={btnGhost}>
            <RotateCcw className="h-3.5 w-3.5" />
            按知识点出题
          </button>
        ) : null}
      </div>
    </div>
  );
}
