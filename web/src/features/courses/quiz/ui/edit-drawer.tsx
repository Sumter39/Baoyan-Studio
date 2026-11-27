"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Eye, Loader2, Pencil, Save, X } from "lucide-react";

import { cn } from "@/lib/utils";
import { toast } from "@/lib/toast";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { QuizMarkdown } from "./markdown";
import { BTN_GHOST, BTN_SAND_FILLED, DEMO_ICON_BTN } from "./styles";
import type { AnswerValue, QuestionOption, QuestionType } from "../types";

const letter = (index: number) => String.fromCharCode(65 + index);

type Loaded = {
  id: number;
  type: QuestionType;
  stem: string;
  options: QuestionOption[];
  answer: AnswerValue;
  explanation: string;
  sourceChapterTitle: string;
  sourceQuote: string;
};

type Draft = {
  stem: string;
  options: QuestionOption[];
  answer: AnswerValue;
  explanation: string;
  sourceQuote: string;
};

const clone = (value: Loaded): Draft => ({
  stem: value.stem,
  options: value.options,
  answer: value.answer,
  explanation: value.explanation,
  sourceQuote: value.sourceQuote,
});

const sameAnswer = (a: AnswerValue, b: AnswerValue) => JSON.stringify(a) === JSON.stringify(b);

export function EditDrawer({
  courseId,
  questionId,
  onClose,
  onSaved,
}: {
  courseId: number;
  questionId: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [preview, setPreview] = useState(false);
  const [closing, setClosing] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const stemRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const res = await fetch(`/api/learn/quiz/questions/${questionId}?courseId=${courseId}`);
        const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; question?: Loaded } | null;
        if (!res.ok || !json?.ok || !json.question) throw new Error(json?.error ?? "题目加载失败");
        if (!alive) return;
        setLoaded(json.question);
        setDraft(clone(json.question));
        requestAnimationFrame(() => stemRef.current?.focus({ preventScroll: true }));
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "题目加载失败");
        onClose();
      }
    })();
    return () => {
      alive = false;
    };
  }, [courseId, questionId, onClose]);

  const dirty = !!(loaded && draft) && JSON.stringify({ ...draft, options: draft.options.map((o) => o.text) }) !==
    JSON.stringify({ ...clone(loaded), options: loaded.options.map((o) => o.text) });

  const answerKeys = Array.isArray(draft?.answer) ? draft.answer : [];
  const valid =
    !!draft &&
    draft.stem.trim().length > 0 &&
    (loaded?.type === "judge" || loaded?.type === "fill" || draft.options.every((o) => o.text.trim().length > 0)) &&
    (loaded?.type === "judge"
      ? typeof draft.answer === "boolean"
      : loaded?.type === "fill"
        ? Array.isArray(draft.answer) && draft.answer.some((v) => typeof v === "string" && v.trim())
        : answerKeys.length > 0);

  const requestClose = () => {
    if (saving) return;
    if (dirty) {
      setDiscardOpen(true);
      return;
    }
    closeNow();
  };

  const closeNow = () => {
    setClosing(true);
    window.setTimeout(onClose, 170);
  };

  const save = async () => {
    if (!draft || !loaded || !valid) {
      toast.error("题干和每个选项都不能为空");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/learn/quiz/questions/${loaded.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courseId,
          stem: draft.stem,
          options: loaded.type === "judge" ? [] : draft.options,
          answer: draft.answer,
          explanation: draft.explanation,
          sourceQuote: draft.sourceQuote,
        }),
      });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !json?.ok) throw new Error(json?.error ?? "保存失败");
      const answerChanged = !sameAnswer(loaded.answer, draft.answer);
      toast.success(answerChanged ? "已保存，这道题的错题记录已重置" : "已保存");
      closeNow();
      onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "保存失败");
    } finally {
      setSaving(false);
    }
  };

  const setAnswerKey = (key: string) => {
    if (!draft || !loaded) return;
    if (loaded.type === "multiple") {
      setDraft({
        ...draft,
        answer: answerKeys.includes(key) ? answerKeys.filter((k) => k !== key) : [...answerKeys, key],
      });
      return;
    }
    setDraft({ ...draft, answer: [key] });
  };

  return (
    <div className="absolute inset-0 z-[55] flex justify-end">
      <button
        type="button"
        aria-label="关闭编辑"
        onClick={requestClose}
        className={cn(
          "absolute inset-0 cursor-default bg-neutral-900/15 backdrop-blur-[1px]",
          closing ? "motion-safe:animate-[quiz-fade-out_150ms_ease-in_both]" : "motion-safe:animate-[quiz-fade-in_180ms_ease-out_both]",
        )}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="编辑题目"
        style={{ width: preview ? "100%" : 440 }}
        className={cn(
          "relative flex h-full flex-col overflow-hidden border-l border-neutral-200 bg-white shadow-[-18px_0_50px_-30px_rgba(0,0,0,0.35)] motion-safe:transition-[width] motion-safe:duration-300 motion-safe:ease-[cubic-bezier(0.22,1,0.36,1)]",
          closing
            ? "motion-safe:animate-[quiz-sheet-out_170ms_ease-in_both]"
            : "motion-safe:animate-[quiz-sheet-in_260ms_cubic-bezier(0.22,1,0.36,1)_both]",
        )}
      >
        <div className="flex shrink-0 items-center gap-2 border-b border-neutral-200/70 px-5 py-3.5">
          <h3 className="quiz-serif min-w-0 flex-1 truncate text-[16px] font-semibold leading-6 text-neutral-900">编辑题目</h3>
          <button
            type="button"
            aria-label={preview ? "返回编辑" : "预览"}
            onClick={() => setPreview((v) => !v)}
            className={cn(
              "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border-[0.5px] px-2.5 text-[11px] font-medium transition-colors duration-200",
              preview
                ? "border-neutral-300 bg-neutral-100 text-neutral-900"
                : "border-neutral-200 bg-white text-neutral-600 hover:border-neutral-300 hover:bg-neutral-50 hover:text-neutral-900",
            )}
          >
            {preview ? <Pencil size={11} /> : <Eye size={11} />}
            {preview ? "编辑" : "预览"}
          </button>
          <button type="button" aria-label="关闭编辑" onClick={requestClose} className={cn(DEMO_ICON_BTN, "-mr-1 shrink-0")}>
            <X size={14} />
          </button>
        </div>

        {!draft || !loaded ? (
          <div className="flex flex-1 items-center justify-center">
            <Loader2 size={16} className="animate-spin text-neutral-300" />
          </div>
        ) : (
          <>
            <div className="flex min-h-0 flex-1 flex-row-reverse overflow-hidden">
              {preview && (
                <div
                  role="region"
                  aria-label="题目预览"
                  className="w-[340px] shrink-0 overflow-y-auto border-l border-neutral-200/70 bg-[#fafafa] px-4 py-5 motion-safe:animate-[quiz-preview-in_240ms_cubic-bezier(0.22,1,0.36,1)_both]"
                >
                  <div className="rounded-xl border-[0.5px] border-[#eadfce] bg-[#faf7f0] p-4">
                    <div className="text-pretty text-[13px] leading-[1.8] text-neutral-900">
                      <QuizMarkdown text={draft.stem} />
                    </div>
                    {loaded.type === "judge" ? (
                      <div className="mt-4 flex flex-col gap-1.5">
                        {[true, false].map((value) => {
                          const on = draft.answer === value;
                          return (
                            <div
                              key={String(value)}
                              className={cn(
                                "flex items-start gap-2 rounded-lg px-2.5 py-2 text-[12.5px] leading-[1.7]",
                                on ? "bg-white shadow-[inset_0_0_0_1px_#e8ddc9]" : "bg-white/45",
                              )}
                            >
                              <span className={cn("quiz-serif mt-px shrink-0 text-[11px] font-semibold", on ? "text-[#8a6a3c]" : "text-neutral-400")}>
                                {value ? "对" : "错"}
                              </span>
                              {on && <Check size={12} className="ml-auto mt-0.5 shrink-0 text-[#8a6a3c]" />}
                            </div>
                          );
                        })}
                      </div>
                    ) : loaded.type === "fill" ? (
                      <p className="mt-4 rounded-lg bg-white px-2.5 py-2 text-[12.5px] text-emerald-700">
                        {Array.isArray(draft.answer) ? draft.answer.join(" / ") : ""}
                      </p>
                    ) : (
                      <div className="mt-4 flex flex-col gap-1.5">
                        {draft.options.map((opt) => {
                          const on = answerKeys.includes(opt.key);
                          return (
                            <div
                              key={opt.key}
                              className={cn(
                                "flex items-start gap-2 rounded-lg px-2.5 py-2 text-[12.5px] leading-[1.7]",
                                on ? "bg-white shadow-[inset_0_0_0_1px_#e8ddc9]" : "bg-white/45",
                              )}
                            >
                              <span className={cn("quiz-serif mt-px shrink-0 text-[11px] font-semibold", on ? "text-[#8a6a3c]" : "text-neutral-400")}>
                                {opt.key}
                              </span>
                              <span className="min-w-0 flex-1 text-neutral-800">
                                <QuizMarkdown text={opt.text} inline />
                              </span>
                              {on && <Check size={12} className="mt-0.5 shrink-0 text-[#8a6a3c]" />}
                            </div>
                          );
                        })}
                      </div>
                    )}
                    {draft.explanation.trim() && (
                      <div className="mt-4 border-t border-[#eadfce] pt-3 text-[12px] leading-[1.8] text-neutral-700">
                        <QuizMarkdown text={draft.explanation} />
                      </div>
                    )}
                    {loaded.sourceChapterTitle.trim() && (
                      <p className="mt-3 text-[10.5px] text-neutral-500">出自 {loaded.sourceChapterTitle}</p>
                    )}
                  </div>
                </div>
              )}

              <div className={cn("min-h-0 overflow-y-auto px-5 py-5", preview ? "w-[440px] shrink-0" : "w-full")}>
                <label className="block">
                  <span className="quiz-serif text-[14px] font-semibold tracking-[0.02em] text-neutral-900">题干</span>
                  <textarea
                    ref={stemRef}
                    value={draft.stem}
                    onChange={(e) => setDraft({ ...draft, stem: e.target.value })}
                    className="mt-2 block min-h-[84px] w-full resize-y rounded-lg border-[0.5px] border-neutral-200 bg-white px-3 py-2.5 text-[13px] leading-[1.7] text-neutral-800 outline-none transition-[border-color,box-shadow] duration-200 focus:border-neutral-400 focus:shadow-[0_0_0_3px_rgba(0,0,0,0.035)]"
                  />
                </label>

                {loaded.type === "judge" ? (
                  <div className="mt-6">
                    <span className="quiz-serif text-[14px] font-semibold tracking-[0.02em] text-neutral-900">答案</span>
                    <div className="mt-2 flex gap-2">
                      {[true, false].map((value) => (
                        <button
                          key={String(value)}
                          type="button"
                          aria-pressed={draft.answer === value}
                          onClick={() => setDraft({ ...draft, answer: value })}
                          className={cn(
                            "inline-flex h-9 items-center rounded-lg border-[0.5px] px-4 text-[12px] font-medium transition-colors",
                            draft.answer === value
                              ? "border-[#d9bf94] bg-[#faf7f0] text-[#4a3d2b]"
                              : "border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-50",
                          )}
                        >
                          {value ? "对" : "错"}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : loaded.type === "fill" ? (
                  <div className="mt-6">
                    <span className="quiz-serif text-[14px] font-semibold tracking-[0.02em] text-neutral-900">答案</span>
                    <input
                      value={Array.isArray(draft.answer) ? draft.answer.join(" / ") : ""}
                      onChange={(e) =>
                        setDraft({ ...draft, answer: e.target.value.split("/").map((v) => v.trim()).filter(Boolean) })
                      }
                      aria-label="可接受答案，用 / 分隔"
                      className="mt-2 block h-9 w-full rounded-lg border-[0.5px] border-neutral-200 bg-white px-3 text-[13px] text-neutral-800 outline-none transition-[border-color,box-shadow] duration-200 focus:border-neutral-400 focus:shadow-[0_0_0_3px_rgba(0,0,0,0.035)]"
                    />
                  </div>
                ) : (
                  <div className="mt-6">
                    <span className="quiz-serif text-[14px] font-semibold tracking-[0.02em] text-neutral-900">选项</span>
                    <div className="mt-2 flex flex-col gap-2">
                      {draft.options.map((opt, i) => {
                        const on = answerKeys.includes(opt.key);
                        return (
                          <div
                            key={opt.key}
                            className={cn(
                              "flex items-center gap-2 rounded-lg border-[0.5px] px-2.5 py-1.5 transition-colors duration-200",
                              on ? "border-[#d9bf94] bg-[#faf7f0]" : "border-neutral-200 bg-white",
                            )}
                          >
                            <button
                              type="button"
                              aria-label={`${loaded.type === "multiple" ? "切换" : "设"} ${opt.key} 为答案`}
                              aria-pressed={on}
                              onClick={() => setAnswerKey(opt.key)}
                              className={cn(
                                "quiz-serif flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[11.5px] font-semibold transition-colors duration-200",
                                on ? "bg-[#b08850] text-white" : "bg-neutral-100 text-neutral-500 hover:bg-neutral-200",
                              )}
                            >
                              {letter(i)}
                            </button>
                            <input
                              value={opt.text}
                              aria-label={`选项 ${letter(i)}`}
                              onChange={(e) =>
                                setDraft({
                                  ...draft,
                                  options: draft.options.map((item, j) => (j === i ? { ...item, text: e.target.value } : item)),
                                })
                              }
                              className="h-8 min-w-0 flex-1 bg-transparent text-[13px] text-neutral-800 outline-none"
                            />
                            {on && <Check size={13} className="shrink-0 text-[#8a6a3c]" />}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="mt-6">
                  <span className="quiz-serif text-[14px] font-semibold tracking-[0.02em] text-neutral-900">解析</span>
                  <textarea
                    value={draft.explanation}
                    onChange={(e) => setDraft({ ...draft, explanation: e.target.value })}
                    className="mt-2 block min-h-[96px] w-full resize-y rounded-lg border-[0.5px] border-neutral-200 bg-white px-3 py-2.5 text-[13px] leading-[1.7] text-neutral-800 outline-none transition-[border-color,box-shadow] duration-200 focus:border-neutral-400 focus:shadow-[0_0_0_3px_rgba(0,0,0,0.035)]"
                  />
                </div>

                <div className="mt-6">
                  <span className="quiz-serif text-[14px] font-semibold tracking-[0.02em] text-neutral-900">来源片段</span>
                  <textarea
                    value={draft.sourceQuote}
                    onChange={(e) => setDraft({ ...draft, sourceQuote: e.target.value })}
                    className="mt-2 block min-h-[64px] w-full resize-y rounded-lg border-[0.5px] border-neutral-200 bg-white px-3 py-2.5 text-[13px] leading-[1.7] text-neutral-800 outline-none transition-[border-color,box-shadow] duration-200 focus:border-neutral-400 focus:shadow-[0_0_0_3px_rgba(0,0,0,0.035)]"
                  />
                </div>
              </div>
            </div>

            <div className="shrink-0 border-t border-neutral-200/70 px-5 py-3.5">
              <div className="flex items-center gap-3">
                <p className="min-w-0 flex-1 text-[10.5px] leading-4 text-red-600">
                  {!valid
                    ? "题干和每个选项都不能为空"
                    : loaded.type !== "judge" && !sameAnswer(loaded.answer, draft.answer)
                      ? "答案已改，保存后会重置这道题的错题记录"
                      : dirty
                        ? "有未保存的修改"
                        : ""}
                </p>
                <div className="flex shrink-0 items-center gap-2">
                  <button type="button" className={BTN_GHOST} onClick={requestClose}>
                    取消
                  </button>
                  <button type="button" className={BTN_SAND_FILLED} disabled={!dirty || !valid || saving} onClick={() => void save()}>
                    {saving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} className="text-[#8a6a3c]" />}
                    保存修改
                  </button>
                </div>
              </div>
            </div>
          </>
        )}
      </div>

      <ConfirmDialog
        open={discardOpen}
        tone="neutral"
        position="absolute"
        title="未保存的修改"
        description="这道题有尚未保存的修改，关闭编辑将丢弃这些改动。"
        confirmText="保存并关闭"
        icon={<Save size={16} />}
        confirmIcon={<Save size={13} />}
        secondaryText="不保存"
        secondaryTone="danger"
        onCancel={() => setDiscardOpen(false)}
        onSecondary={() => {
          setDiscardOpen(false);
          closeNow();
        }}
        onConfirm={() => {
          setDiscardOpen(false);
          void save();
        }}
      />
    </div>
  );
}