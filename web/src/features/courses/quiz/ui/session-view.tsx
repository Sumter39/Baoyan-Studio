"use client";

import { useEffect, useMemo, useState } from "react";
import { readSessionMemory, useScrollMemory, writeSessionMemory } from "@/hooks/use-scroll-memory";
import { ArrowLeft, BookOpen, Check, Loader2, MessageCircle, Star, X } from "lucide-react";

import { cn } from "@/lib/utils";
import { toast } from "@/lib/toast";
import { plainStem } from "./stem";
import { QuizMarkdown } from "./markdown";
import { BTN_GHOST, DEMO_BTN_SAND, DEMO_ICON_BTN } from "./styles";
import { CountNumber, Donut, type DonutDatum } from "./viz";
import type { AnswerValue, QuizRow, QuizSessionDetail, QuizSessionQuestion } from "../types";

const letter = (index: number) => String.fromCharCode(65 + index);

export type SessionReport = { total: number; correct: number; wrong: QuizRow[]; mode: string };

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } & T;
  if (!res.ok || json?.ok === false) throw new Error(json?.error ?? "请求失败");
  return json;
}

function judgeOptions(): { key: string; text: string; value: boolean }[] {
  return [
    { key: "true", text: "对", value: true },
    { key: "false", text: "错", value: false },
  ];
}

function answerLabel(question: QuizSessionQuestion, value: AnswerValue): string {
  if (question.type === "judge") return value === true ? "对" : "错";
  if (question.type === "fill") return Array.isArray(value) ? value.join(" / ") : String(value);
  const keys = Array.isArray(value) ? value : [];
  return keys.join("、");
}

export function SessionView({
  courseId,
  detail,
  memoryKey,
  starred,
  onBack,
  onToggleStar,
  onFinished,
}: {
  courseId: number;
  detail: QuizSessionDetail;
  memoryKey?: string;
  starred: Set<number>;
  onBack: () => void;
  onToggleStar: (questionId: number) => void;
  onFinished: (report: SessionReport) => void;
}) {
  const [grades, setGrades] = useState(detail.grades);
  const gradeByQuestion = useMemo(() => new Map(grades.map((g) => [g.questionId, g])), [grades]);
  const firstUnanswered = detail.questions.findIndex((q) => !gradeByQuestion.has(q.id));
  const [index, setIndex] = useState(firstUnanswered === -1 ? detail.questions.length - 1 : firstUnanswered);
  const [picks, setPicks] = useState<Record<number, string | string[] | boolean>>({});
  const [fillInput, setFillInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const scrollRef = useScrollMemory(memoryKey ? `${memoryKey}:scroll` : null, true);

  useEffect(() => {
    if (!memoryKey) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setHydrated(true);
      return;
    }
    const memory = readSessionMemory<{
      index?: number;
      picks?: Record<number, string | string[] | boolean>;
      fillInput?: string;
    }>(memoryKey);
    if (memory) {
      if (Number.isInteger(memory.index)) setIndex(Math.min(Math.max(0, memory.index!), detail.questions.length - 1));
      if (memory.picks) setPicks(memory.picks);
      if (typeof memory.fillInput === "string") setFillInput(memory.fillInput);
    }
    setHydrated(true);
  }, [detail.questions.length, memoryKey]);

  useEffect(() => {
    if (hydrated && memoryKey) writeSessionMemory(memoryKey, { index, picks, fillInput });
  }, [fillInput, hydrated, index, memoryKey, picks]);

  const question = detail.questions[index];
  const grade = question ? gradeByQuestion.get(question.id) : undefined;
  const answered = !!grade;
  const last = index === detail.questions.length - 1;
  const pick = question ? picks[question.id] : undefined;

  const isPicked = (key: string) => {
    if (question?.type === "multiple") return Array.isArray(pick) && pick.includes(key);
    return pick === key;
  };

  const togglePick = (key: string) => {
    if (!question || answered) return;
    if (question.type === "multiple") {
      const list = Array.isArray(pick) ? [...pick] : [];
      const at = list.indexOf(key);
      if (at >= 0) list.splice(at, 1);
      else list.push(key);
      setPicks((prev) => ({ ...prev, [question.id]: list }));
      return;
    }
    setPicks((prev) => ({ ...prev, [question.id]: key }));
  };

  const pickJudge = (value: boolean) => {
    if (!question || answered) return;
    setPicks((prev) => ({ ...prev, [question.id]: value }));
  };

  const submit = async () => {
    if (!question) return;
    if (!answered) {
      let value: AnswerValue | null = null;
      if (question.type === "fill") value = fillInput.trim() ? [fillInput.trim()] : null;
      else if (question.type === "judge") value = typeof pick === "boolean" ? pick : null;
      else if (question.type === "single") value = typeof pick === "string" ? [pick] : null;
      else value = Array.isArray(pick) && pick.length ? pick : null;
      if (value === null) return;
      setBusy(true);
      try {
        const res = await postJson<{ grade: (typeof grades)[number] }>(
          `/api/learn/quiz/practice/${detail.id}/answer`,
          { courseId, questionId: question.id, answer: value },
        );
        setGrades((prev) => [...prev, res.grade]);
        if (question.type === "fill") setFillInput("");
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "提交失败");
      } finally {
        setBusy(false);
      }
      return;
    }
    if (!last) {
      setIndex((i) => Math.min(detail.questions.length - 1, i + 1));
      return;
    }
    setFinishing(true);
    try {
      const res = await postJson<SessionReport>(`/api/learn/quiz/practice/${detail.id}/finish`, { courseId });
      onFinished({ total: res.total, correct: res.correct, wrong: res.wrong, mode: detail.mode });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "结束练习失败");
    } finally {
      setFinishing(false);
    }
  };

  if (!question) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
        <p className="text-[12px] text-neutral-500">这一轮没有题目</p>
        <button type="button" className={BTN_GHOST} onClick={onBack}>
          返回
        </button>
      </div>
    );
  }

  const correctKeys =
    question.type === "judge"
      ? grade
        ? [grade.correctAnswer === true ? "true" : "false"]
        : []
      : grade && Array.isArray(grade.correctAnswer)
        ? grade.correctAnswer
        : [];

  const submitLabel = answered ? (last ? "看报告" : "下一题") : "提交";
  const canSubmit = answered || (question.type === "fill" ? fillInput.trim().length > 0 : pick !== undefined && !(Array.isArray(pick) && pick.length === 0));

  return (
    <div className="flex h-full min-h-0 flex-col bg-white motion-safe:animate-[quiz-enter_220ms_cubic-bezier(0.22,1,0.36,1)]">
      <div className="shrink-0 border-b border-neutral-200/70 px-5">
        <div className="mx-auto flex h-[52px] w-full max-w-[660px] items-center gap-3">
          <button type="button" className={DEMO_ICON_BTN} aria-label="返回题集" onClick={onBack}>
            <ArrowLeft size={15} />
          </button>
          <p className="min-w-0 flex-1 truncate text-[11.5px] text-neutral-700">{question.chapterTitle}</p>
          <div className="hidden items-center gap-1 sm:flex">
            {detail.questions.map((q, i) => {
              const filled = gradeByQuestion.has(q.id);
              return (
                <i
                  key={q.id}
                  className={cn(
                    "h-1 rounded-full transition-[width,background-color] duration-300",
                    i === index ? "w-5 bg-[#b08850]" : filled ? "w-3 bg-neutral-900" : "w-3 bg-neutral-200",
                  )}
                />
              );
            })}
          </div>
          <span className="text-[10.5px] tabular-nums text-neutral-500">
            {index + 1} / {detail.questions.length}
          </span>
          <button
            type="button"
            className={DEMO_ICON_BTN}
            aria-label={starred.has(question.id) ? "取消收藏" : "收藏本题"}
            onClick={() => onToggleStar(question.id)}
          >
            <Star
              size={15}
              className={cn("transition-colors duration-200", starred.has(question.id) && "fill-amber-500 text-amber-500")}
            />
          </button>
        </div>
      </div>

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto">
        <div key={question.id} className="mx-auto w-full max-w-[660px] px-6 py-7 motion-safe:animate-[quiz-enter_220ms_cubic-bezier(0.22,1,0.36,1)]">
          <div className="quiz-serif text-pretty text-[18px] leading-[1.75] tracking-[0.005em] text-neutral-900">
            <QuizMarkdown text={question.stem} />
          </div>

          {question.type === "fill" ? (
            <input
              value={fillInput}
              disabled={answered}
              onChange={(e) => setFillInput(e.target.value)}
              aria-label="填写答案"
              className="mt-6 block h-[50px] w-full rounded-lg border-[0.5px] border-neutral-200 bg-white px-4 text-[13.5px] text-neutral-800 outline-none transition-[border-color,box-shadow] focus:border-neutral-400 focus:shadow-[0_0_0_3px_rgba(0,0,0,0.035)] disabled:bg-neutral-50"
            />
          ) : (
            <div className="mt-6 flex flex-col gap-2">
              {(question.type === "judge" ? judgeOptions() : question.options.map((o) => ({ key: o.key, text: o.text, value: o.key }))).map((opt, i) => {
                const selected = question.type === "judge" ? pick === opt.value : isPicked(opt.key);
                const correct = answered && (question.type === "judge" ? grade!.correctAnswer === opt.value : correctKeys.includes(opt.key));
                const wrong = answered && selected && !correct;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    disabled={answered}
                    onClick={() => (question.type === "judge" ? pickJudge(opt.value as boolean) : togglePick(opt.key))}
                    className={cn(
                      "flex min-h-[50px] w-full items-center gap-3 rounded-lg border-[0.5px] border-neutral-200 bg-white px-4 py-2.5 text-left transition-[background-color,border-color] duration-200",
                      !answered && !selected && "hover:border-neutral-300 hover:bg-neutral-50",
                      selected && !answered && "border-neutral-900 bg-neutral-50",
                      correct && "border-emerald-500 bg-emerald-50",
                      wrong && "border-red-400 bg-red-50",
                    )}
                  >
                    <span
                      className={cn(
                        "flex h-[22px] w-[22px] shrink-0 items-center justify-center border-[0.5px] border-neutral-300 text-[10.5px] text-neutral-600 transition-colors duration-200",
                        question.type === "multiple" ? "rounded-[4px]" : "rounded-md",
                        selected && !answered && "border-neutral-900 bg-neutral-900 text-white",
                        correct && "border-emerald-500 bg-emerald-500 text-white",
                        wrong && "border-red-400 bg-red-400 text-white",
                        (selected || correct || wrong) && "motion-safe:animate-[quiz-letter-pop_260ms_cubic-bezier(0.34,1.56,0.64,1)]",
                      )}
                    >
                      {letter(i)}
                    </span>
                    <span
                      className={cn(
                        "flex-1 text-[13.5px] leading-[1.55] text-neutral-800",
                        correct && "text-emerald-800",
                        wrong && "text-red-800",
                      )}
                    >
                      {question.type === "judge" ? opt.text : <QuizMarkdown text={opt.text} inline />}
                    </span>
                    {correct && <Check size={15} className="shrink-0 text-emerald-500 motion-safe:animate-[quiz-icon-pop_220ms] " />}
                    {wrong && <X size={15} className="shrink-0 text-red-400 motion-safe:animate-[quiz-icon-pop_220ms]" />}
                  </button>
                );
              })}
            </div>
          )}

          {answered && (
            <div className={cn("mt-6 rounded-lg px-4 py-3.5 motion-safe:animate-[quiz-pop-in_240ms_cubic-bezier(0.22,1,0.36,1)]", grade!.correct ? "bg-emerald-50" : "bg-red-50")}>
              <div className="text-pretty text-[13px] leading-[1.8] text-neutral-800">
                <QuizMarkdown text={grade!.explanation} />
              </div>
              <div className="mt-3 flex min-w-0 items-center gap-3">
                <span className="inline-flex min-w-0 flex-1 items-center gap-1.5 text-[11px] text-neutral-800">
                  <BookOpen size={11} className="shrink-0 text-[#b08850]" />
                  <span className="truncate">
                    出自 {grade!.sourceChapterTitle}
                    {!grade!.correct && ` · 正确答案 ${answerLabel(question, grade!.correctAnswer)}`}
                  </span>
                </span>
                <button
                  type="button"
                  className="ml-auto inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg border-[0.5px] border-[#e5d7bf] bg-white px-2.5 text-[11px] font-medium text-[#4a3d2b] shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_1px_2px_rgba(90,70,40,0.06)] transition-[background-color,border-color,transform,scale] duration-200 hover:border-[#d8c5a4] hover:bg-[#fbf8f1] active:scale-[0.97]"
                  onClick={async () => {
                    const text = `题目：${plainStem(question.stem)}\n答案：${answerLabel(question, grade!.correctAnswer)}\n解析：${grade!.explanation}`;
                    try {
                      await navigator.clipboard.writeText(text);
                      toast.success("题目已复制，可粘贴到右侧对话");
                    } catch {
                      toast.error("复制失败");
                    }
                  }}
                >
                  <MessageCircle size={12} className="shrink-0 text-[#b08850]" />
                  问 AI
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="shrink-0 border-t border-neutral-200/70 px-5">
        <div className="mx-auto flex h-16 w-full max-w-[660px] items-center justify-end">
          <button
            type="button"
            aria-label={submitLabel}
            className={cn(DEMO_BTN_SAND, "h-9 min-w-[96px] rounded-lg px-4 text-[12px]")}
            disabled={!canSubmit || busy || finishing}
            onClick={() => void submit()}
          >
            {busy || finishing ? (
              <Loader2 size={13} className="animate-spin" />
            ) : (
              <span aria-hidden className="grid place-items-center overflow-hidden">
                {["提交", "下一题", "看报告"].map((label) => (
                  <span
                    key={label}
                    className={cn(
                      "col-start-1 row-start-1 whitespace-nowrap transition-[opacity,transform] duration-200 ease-out",
                      label === submitLabel ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-1 opacity-0",
                    )}
                  >
                    {label}
                  </span>
                ))}
              </span>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

export function ReportView({ report, onBack, onRetryWrong }: { report: SessionReport; onBack: () => void; onRetryWrong: () => void }) {
  const items: DonutDatum[] = [
    { key: "correct", label: "答对", value: report.correct, color: "#10b981" },
    { key: "wrong", label: "答错", value: Math.max(0, report.total - report.correct), color: "#f2a49e" },
  ];
  return (
    <div className="mx-auto h-full w-full max-w-[720px] overflow-y-auto px-6 py-6 motion-safe:animate-[quiz-enter_220ms_cubic-bezier(0.22,1,0.36,1)]">
      <section className="flex flex-col gap-6 border-b border-neutral-200/70 pb-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-[10.5px] tracking-[0.08em] text-neutral-400">本轮练习</p>
          <div className="mt-2 flex items-baseline gap-1">
            <CountNumber value={report.correct} className="quiz-serif text-[40px] font-normal leading-none tracking-[-0.02em] text-neutral-900" />
            <span className="quiz-serif text-[17px] leading-none text-neutral-300">/{report.total}</span>
            <span className="ml-2 text-[11.5px] text-neutral-500">答对</span>
          </div>
        </div>
        <div className="flex w-full items-center justify-between gap-4 sm:w-auto sm:justify-end">
          <Donut items={items} size={96} thickness={12} caption="作答" />
          <button type="button" className={BTN_GHOST} onClick={onBack}>
            回题集
          </button>
        </div>
      </section>

      {report.wrong.length === 0 ? (
        <p className="py-12 text-center text-[12px] text-neutral-500">全对</p>
      ) : (
        <section className="mt-5">
          <h3 className="quiz-serif text-[14px] font-semibold tracking-[0.02em] text-neutral-900">错题</h3>
          <div className="mt-2 border-t border-neutral-200">
            {report.wrong.map((q, i) => (
              <div
                key={q.id}
                style={{ animationDelay: `${i * 36}ms` }}
                className="flex items-start gap-3 border-b border-neutral-200 py-3 last:border-b-0 motion-safe:animate-[quiz-enter_200ms_cubic-bezier(0.22,1,0.36,1)_both]"
              >
                <span className="quiz-serif w-4 shrink-0 pt-0.5 text-[9.5px] tabular-nums text-neutral-300">{String(i + 1).padStart(2, "0")}</span>
                <p className="line-clamp-2 min-w-0 flex-1 text-[12px] leading-[1.65] text-neutral-700">{plainStem(q.stem)}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {report.wrong.length > 0 && (
        <div className="mt-5">
          <button type="button" className={DEMO_BTN_SAND} onClick={onRetryWrong}>
            再练错题
          </button>
        </div>
      )}
    </div>
  );
}