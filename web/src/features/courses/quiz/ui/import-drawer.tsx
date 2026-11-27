"use client";

import { useEffect, useRef, useState } from "react";
import { Check, FileUp, Loader2, Sparkles, X } from "lucide-react";

import { cn } from "@/lib/utils";
import { toast } from "@/lib/toast";
import { FileTypeIcon } from "@/components/file-type-icon";
import { BTN_SAND_FILLED, DEMO_ICON_BTN } from "./styles";
import type { QuizDraftQuestion, QuizImportDraft } from "../types";

const ACCEPT = ".docx,.md,.markdown,.pdf,.png";
const EXTS = new Set(["docx", "md", "markdown", "pdf", "png"]);
const STEPS = ["读取内容", "识别题目与答案", "补齐选项与解析", "按章节归类"] as const;

type Stage = "input" | "reading" | "review";

const extOf = (name: string) => (name.split(".").pop() ?? "").toLowerCase();

const answerText = (question: QuizDraftQuestion) => {
  if (question.type === "judge") return question.answer === true ? "对" : "错";
  if (question.type === "fill") return Array.isArray(question.answer) ? question.answer.join(" / ") : "";
  return Array.isArray(question.answer) ? question.answer.join("、") : "";
};

export function ImportDrawer({
  courseId,
  onClose,
  onImported,
}: {
  courseId: number;
  onClose: () => void;
  onImported: (count: number) => void;
}) {
  const [stage, setStage] = useState<Stage>("input");
  const [files, setFiles] = useState<File[]>([]);
  const [text, setText] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<QuizImportDraft | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [closing, setClosing] = useState(false);
  const timers = useRef<number[]>([]);

  useEffect(() => {
    return () => {
      timers.current.forEach((id) => window.clearTimeout(id));
    };
  }, []);

  const ready = files.length > 0 || text.trim().length > 0;
  const chosen = draft ? draft.questions.filter((_, i) => selected.has(i)) : [];

  const close = () => {
    setClosing(true);
    window.setTimeout(onClose, 170);
  };

  const addFiles = (list: FileList | File[] | null) => {
    if (!list) return;
    const incoming = Array.from(list);
    const valid = incoming.filter((f) => EXTS.has(extOf(f.name)));
    if (valid.length < incoming.length) toast.error("只支持 DOCX / MD / PDF / PNG");
    if (!valid.length) return;
    setFiles((prev) => {
      const seen = new Set(prev.map((f) => f.name));
      return [...prev, ...valid.filter((f) => !seen.has(f.name))];
    });
  };

  const removeFile = (name: string) => setFiles((prev) => prev.filter((f) => f.name !== name));

  const startRead = async () => {
    if (!ready || busy) return;
    setStage("reading");
    setStep(0);
    timers.current = [
      window.setTimeout(() => setStep(1), 700),
      window.setTimeout(() => setStep(2), 1500),
      window.setTimeout(() => setStep(3), 2400),
    ];
    try {
      const form = new FormData();
      form.set("courseId", String(courseId));
      form.set("text", text);
      files.forEach((file) => form.append("files", file));
      const res = await fetch("/api/learn/quiz/import", { method: "POST", body: form });
      const json = (await res.json().catch(() => null)) as
        | { ok?: boolean; error?: string; draft?: QuizImportDraft; truncated?: boolean; skippedFiles?: { name: string; error?: string }[] }
        | null;
      if (!res.ok || !json?.ok || !json.draft) throw new Error(json?.error ?? "整理失败");
      const failed = json.skippedFiles?.filter((f) => f.error) ?? [];
      if (failed.length) toast.error(failed.map((f) => `${f.name}：${f.error}`).join("；"));
      if (!json.draft.questions.length) throw new Error("没有整理出可用的题目");
      if (json.truncated) toast.info("内容过长，已按前 12 万字整理");
      setDraft(json.draft);
      setSelected(new Set(json.draft.questions.map((_, i) => i)));
      setStep(4);
      window.setTimeout(() => setStage("review"), 320);
    } catch (e) {
      timers.current.forEach((id) => window.clearTimeout(id));
      toast.error(e instanceof Error ? e.message : "整理失败");
      setStage("input");
    }
  };

  const toggle = (index: number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };

  const confirm = async () => {
    if (!draft || !chosen.length || busy) return;
    setBusy(true);
    try {
      const items = draft.questions
        .map((question, index) => ({ question, index }))
        .filter(({ index }) => selected.has(index))
        .map(({ question }) => ({ chapterTitle: question.chapterTitle, question }));
      const res = await fetch("/api/learn/quiz/import/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ courseId, items }),
      });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; added?: number; skipped?: number } | null;
      if (!res.ok || !json?.ok) throw new Error(json?.error ?? "导入失败");
      if (!json.added) {
        toast.info("这些题已经在题库里了");
        setBusy(false);
        return;
      }
      onImported(json.added);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "导入失败");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="absolute inset-0 z-[55]">
      <button
        type="button"
        aria-label="关闭导入"
        onClick={close}
        className={cn(
          "absolute inset-0 cursor-default bg-neutral-900/15 backdrop-blur-[1px]",
          closing ? "motion-safe:animate-[quiz-fade-out_150ms_ease-in_both]" : "motion-safe:animate-[quiz-fade-in_180ms_ease-out_both]",
        )}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="导入题库"
        className={cn(
          "absolute inset-y-0 right-0 flex w-full max-w-[440px] flex-col overflow-hidden border-l border-neutral-200 bg-white shadow-[-18px_0_50px_-30px_rgba(0,0,0,0.35)]",
          closing
            ? "motion-safe:animate-[quiz-sheet-out_170ms_ease-in_both]"
            : "motion-safe:animate-[quiz-sheet-in_260ms_cubic-bezier(0.22,1,0.36,1)_both]",
        )}
      >
        <div className="flex shrink-0 items-center gap-2 border-b border-neutral-200/70 px-5 py-3.5">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <h3 className="quiz-serif truncate text-[16px] font-semibold leading-6 text-neutral-900">导入题库</h3>
            <span className="shrink-0 rounded-full bg-[#f6f1e7] px-1.5 py-0.5 text-[9.5px] font-medium tracking-[0.04em] text-[#8a6a3c]">AI</span>
          </div>
          <button type="button" aria-label="关闭导入" onClick={close} className={cn(DEMO_ICON_BTN, "-mr-1 shrink-0")}>
            <X size={14} />
          </button>
        </div>

        {stage === "input" && (
          <div className="flex min-h-0 flex-1 flex-col motion-safe:animate-[quiz-enter_180ms_cubic-bezier(0.22,1,0.36,1)]">
            <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 py-5">
              <label
                onDragEnter={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  addFiles(e.dataTransfer.files);
                }}
                className={cn(
                  "flex h-[150px] shrink-0 cursor-pointer flex-col items-center justify-center gap-2.5 rounded-lg border border-dashed text-center transition-[background-color,border-color,transform] duration-200",
                  dragOver
                    ? "scale-[1.01] border-[#d8c5a4] bg-[#faf7f0]"
                    : "border-neutral-200 bg-white hover:border-neutral-300 hover:bg-neutral-50/60",
                )}
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-[#f1e8d8] text-[#b08850]">
                  <FileUp size={15} />
                </span>
                <span className="flex flex-col gap-1">
                  <span className="text-[12.5px] font-medium text-neutral-700">拖动文件到此处</span>
                  <span className="text-[11px] text-neutral-400">.docx / .md / .pdf / .png</span>
                </span>
                <input
                  type="file"
                  multiple
                  accept={ACCEPT}
                  className="hidden"
                  onChange={(e) => {
                    addFiles(e.target.files);
                    e.target.value = "";
                  }}
                />
              </label>

              {files.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  {files.map((file) => (
                    <div
                      key={file.name}
                      className="flex h-9 items-center gap-2.5 rounded-lg border-[0.5px] border-neutral-200 bg-white px-2.5 motion-safe:animate-[quiz-enter_180ms_cubic-bezier(0.22,1,0.36,1)]"
                    >
                      <FileTypeIcon ext={extOf(file.name)} size={14} />
                      <span className="min-w-0 flex-1 truncate text-[12px] text-neutral-800">{file.name}</span>
                      <button
                        type="button"
                        aria-label={`移除 ${file.name}`}
                        onClick={() => removeFile(file.name)}
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-700"
                      >
                        <X size={11} />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex flex-col gap-2">
                <span className="quiz-serif text-[14px] font-semibold tracking-[0.02em] text-neutral-900">粘贴文本</span>
                <textarea
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  aria-label="粘贴文本"
                  className="block h-[240px] w-full resize-y rounded-lg border-[0.5px] border-neutral-200 bg-white px-3 py-2.5 text-[13px] leading-[1.7] text-neutral-800 outline-none transition-[border-color,box-shadow] duration-200 focus:border-neutral-400 focus:shadow-[0_0_0_3px_rgba(0,0,0,0.035)]"
                />
              </div>
            </div>

            <div className="flex shrink-0 justify-end border-t border-neutral-200/70 px-5 py-3.5">
              <button type="button" className={BTN_SAND_FILLED} disabled={!ready} onClick={() => void startRead()}>
                <Sparkles size={12} className="text-[#8a6a3c]" />
                AI 整理
              </button>
            </div>
          </div>
        )}

        {stage === "reading" && (
          <div className="flex min-h-0 flex-1 flex-col px-5 py-5 motion-safe:animate-[quiz-enter_180ms_cubic-bezier(0.22,1,0.36,1)]">
            <div className="rounded-xl border-[0.5px] border-[#eadfce] bg-[#faf7f0] p-4">
              <div className="flex items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[#f1e8d8] text-[#b08850]">
                  <Sparkles size={15} />
                </span>
                <p className="min-w-0 flex-1 text-[12.5px] font-medium text-[#3f3324]">AI 正在整理</p>
              </div>
              <div className="mt-4 flex flex-col gap-2">
                {STEPS.map((label, i) => {
                  const done = i < step;
                  const active = i === step;
                  return (
                    <div key={label} className="flex items-center gap-2 text-[11.5px]">
                      <span
                        className={cn(
                          "flex h-[18px] w-[18px] shrink-0 items-center justify-center transition-colors duration-200",
                          done ? "text-emerald-600" : active ? "text-[#b08850]" : "text-neutral-300",
                        )}
                      >
                        {done ? <Check size={12} strokeWidth={2.6} /> : active ? <Loader2 size={11} className="animate-spin" /> : <span className="h-px w-1.5 rounded-full bg-neutral-300" />}
                      </span>
                      <span className={cn(done ? "text-neutral-700" : active ? "font-medium text-neutral-900" : "text-neutral-400")}>{label}</span>
                    </div>
                  );
                })}
              </div>
              <div className="mt-4 h-1 overflow-hidden rounded-full bg-[#e8dfd0]">
                <span
                  className="block h-full rounded-full bg-[#b08850] transition-[width] duration-500"
                  style={{ width: `${Math.min(1, step / STEPS.length) * 100}%` }}
                />
              </div>
            </div>
          </div>
        )}

        {stage === "review" && draft && (
          <div className="flex min-h-0 flex-1 flex-col px-5 py-5 motion-safe:animate-[quiz-enter_180ms_cubic-bezier(0.22,1,0.36,1)]">
            <div className="min-h-0 flex-1 overflow-y-auto">
              {draft.questions.map((question, index) => {
                const previous = draft.questions[index - 1];
                const showChapter = !previous || previous.chapterTitle !== question.chapterTitle;
                return (
                  <div key={`${question.stem}-${index}`}>
                    {showChapter && (
                      <div className="sticky top-0 z-10 flex items-baseline gap-2 bg-white pb-1 pt-3.5">
                        <span className="truncate text-[12px] font-semibold text-neutral-900">{question.chapterTitle || "未分章"}</span>
                      </div>
                    )}
                    <button
                      type="button"
                      aria-pressed={selected.has(index)}
                      onClick={() => toggle(index)}
                      className="flex w-full items-start gap-3 border-b border-neutral-100 py-2.5 pr-1 text-left transition-colors hover:bg-neutral-50/70"
                    >
                      <span
                        className={cn(
                          "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border-[0.5px] transition-colors",
                          selected.has(index) ? "border-[#b08850] bg-[#b08850] text-white" : "border-neutral-300 bg-white text-transparent",
                        )}
                      >
                        <Check size={9} />
                      </span>
                      <span className="min-w-0 flex-1 text-[12.5px] leading-[1.65] text-neutral-800">{question.stem}</span>
                      <span className="shrink-0 pt-px text-[11.5px] font-medium text-emerald-700">{answerText(question)}</span>
                    </button>
                  </div>
                );
              })}
            </div>
            <div className="mt-3 flex shrink-0 items-center justify-end border-t border-neutral-100 pt-3">
              <button type="button" className={BTN_SAND_FILLED} disabled={!chosen.length || busy} onClick={() => void confirm()}>
                {busy ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} className="text-[#8a6a3c]" />}
                {busy ? "导入中…" : `导入 ${chosen.length} 题`}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}