"use client";

import { Check, FileText, Loader2, Plus, Presentation, Upload, X } from "lucide-react";
import { useEffect, useState, type DragEvent } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { DemoFileKind } from "./demo-data";

const pill = "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] leading-4";

export function DemoBadge() {
  return (
    <TooltipProvider delay={300}>
      <Tooltip>
        <TooltipTrigger
          render={
            <span className={cn(pill, "cursor-default border border-sky-100 bg-sky-50 text-sky-700")} />
          }
        >
          Beta
        </TooltipTrigger>
        <TooltipContent>演示数据 · 未接入模型</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

const PIPELINE_STEPS = [
  { label: "解析课件", detail: "抽取文本，保留页码" },
  { label: "提取章节", detail: "识别「章 → 节」结构" },
  { label: "细化知识点", detail: "归纳一句话要点与易混点" },
  { label: "生成知识卡", detail: "挂接原文出处与自测题" },
];

/** 演示上传的两种样本文件（与白名单一致：只收 PDF / PPTX） */
const DEMO_FILES: { name: string; kind: DemoFileKind; pages: number }[] = [
  { name: "数据结构课件-05查找.pdf", kind: "pdf", pages: 32 },
  { name: "数据结构专题-图论入门.pptx", kind: "pptx", pages: 18 },
];

function extOf(name: string) {
  const m = /\.([a-z0-9]+)$/i.exec(name);
  return m ? m[1].toLowerCase() : "";
}

/**
 * 全屏上传浮层：拖拽 / 点选，白名单只收 PDF / PPTX；
 * 选定后跑纯前端模拟流水线（接库后此处换真实解析链路）。
 */
export function UploadOverlay({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [phase, setPhase] = useState<"idle" | "run" | "done">("idle");
  const [step, setStep] = useState(0);
  const [file, setFile] = useState<(typeof DEMO_FILES)[number] | null>(null);
  const [dragOn, setDragOn] = useState(false);

  useEffect(() => {
    if (!open) {
      setPhase("idle");
      setStep(0);
      setFile(null);
      return;
    }
    if (phase !== "run") return;
    if (step >= PIPELINE_STEPS.length) {
      const t = setTimeout(() => setPhase("done"), 500);
      return () => clearTimeout(t);
    }
    const t = setTimeout(() => setStep((s) => s + 1), 900);
    return () => clearTimeout(t);
  }, [open, phase, step]);

  // Esc 关闭浮层
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  function accept(name: string) {
    const ext = extOf(name);
    if (ext !== "pdf" && ext !== "pptx") {
      toast.error("仅支持 PDF / PPTX 课件");
      return;
    }
    // 演示样本：页数按文件名稳定取值，真实链路里来自解析结果
    const demo = DEMO_FILES.find((f) => f.kind === (ext === "pdf" ? "pdf" : "pptx"))!;
    setFile({ ...demo, name });
    setStep(0);
    setPhase("run");
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragOn(false);
    const f = e.dataTransfer.files?.[0];
    if (f) accept(f.name);
  }

  if (!open) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/25 px-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-[520px] rounded-2xl border border-neutral-200 bg-white p-5 shadow-[0_16px_48px_#0000002b]">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-[15px] font-semibold text-[#171717]">上传课件</h2>
            <p className="mt-0.5 text-[11px] text-neutral-400">解析后将生成章节、知识卡与自测题</p>
          </div>
          <button
            type="button"
            aria-label="关闭"
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-md text-neutral-300 transition-colors duration-300 hover:bg-neutral-50 hover:text-neutral-600"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {phase === "idle" ? (
          <>
            <label
              onDragOver={(e) => {
                e.preventDefault();
                setDragOn(true);
              }}
              onDragLeave={() => setDragOn(false)}
              onDrop={onDrop}
              className={cn(
                "mt-4 flex min-h-[220px] cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border border-dashed px-6 text-center transition-all duration-300",
                dragOn ? "border-neutral-400 bg-neutral-50" : "border-neutral-200 bg-neutral-50/40 hover:border-neutral-300 hover:bg-neutral-50",
              )}
            >
              <input
                type="file"
                accept=".pdf,.pptx"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) accept(f.name);
                  e.target.value = "";
                }}
              />
              <span className="flex h-11 w-11 items-center justify-center rounded-xl border border-neutral-200 bg-white text-neutral-400">
                <Upload className="h-4.5 w-4.5" />
              </span>
              <span className="text-[13px] text-neutral-600">
                拖拽课件到这里，或 <span className="font-medium text-neutral-900">点击选择文件</span>
              </span>
              <span className="flex items-center gap-1 text-[10px] text-neutral-400">
                <span className="rounded bg-white px-1.5 py-0.5 ring-1 ring-neutral-150">PDF</span>
                <span className="rounded bg-white px-1.5 py-0.5 ring-1 ring-neutral-150">PPTX</span>
                仅支持这两种课件格式
              </span>
            </label>
            <div className="mt-3 flex items-center justify-between px-1">
              <span className="text-[10px] text-neutral-300">演示环境：也可直接点下方样本体验完整链路</span>
              <div className="flex items-center gap-1.5">
                {DEMO_FILES.map((f) => (
                  <button
                    key={f.name}
                    type="button"
                    onClick={() => accept(f.name)}
                    className="inline-flex items-center gap-1 rounded-md border border-neutral-200 bg-white px-2 py-1 text-[10px] text-neutral-500 transition-colors duration-300 hover:border-neutral-300 hover:text-neutral-800"
                  >
                    {f.kind === "pdf" ? <FileText className="h-3 w-3" /> : <Presentation className="h-3 w-3" />}
                    样本 {f.kind.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>
          </>
        ) : phase === "done" ? (
          <div className="mt-4 flex min-h-[220px] flex-col items-center justify-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50/60 px-6 text-center">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-100 text-emerald-600">
              <Check className="h-5 w-5" />
            </span>
            <span className="text-[13px] font-medium text-emerald-800">「{file?.name}」解析完成</span>
            <span className="text-[11px] leading-4 text-emerald-700/70">
              演示流程到此结束 · 接库后会落库生成大纲，并直接进入课程工作台
            </span>
            <button
              type="button"
              onClick={onClose}
              className="mt-1 inline-flex h-8 items-center rounded-lg border border-emerald-200 bg-white px-3 text-[12px] text-emerald-700 transition-all duration-300 hover:border-emerald-300 active:translate-y-px"
            >
              完成
            </button>
          </div>
        ) : (
          <div className="mt-4 rounded-xl border border-neutral-200 p-4">
            <div className="flex items-center gap-2.5 border-b border-neutral-150 pb-2.5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-neutral-50 text-neutral-500">
                {file?.kind === "pptx" ? <Presentation className="h-3 w-3" /> : <FileText className="h-4 w-4" />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[12px] text-[#262626]">{file?.name}</p>
                <p className="text-[10px] text-neutral-400">
                  {file?.kind.toUpperCase()} · {file?.pages} 页
                </p>
              </div>
              <button
                type="button"
                aria-label="取消"
                onClick={() => setPhase("idle")}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-neutral-300 transition-colors duration-300 hover:bg-neutral-50 hover:text-neutral-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="mt-2.5 space-y-1">
              {PIPELINE_STEPS.map((s, i) => {
                const done = i < step;
                const current = i === step;
                return (
                  <div
                    key={s.label}
                    className={cn(
                      "flex items-center gap-2.5 rounded-lg px-2 py-1.5 transition-colors duration-300",
                      current && "bg-neutral-50",
                    )}
                  >
                    <span
                      className={cn(
                        "flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full border",
                        done
                          ? "border-emerald-300 bg-emerald-50 text-emerald-600"
                          : current
                            ? "border-neutral-300 bg-white text-neutral-500"
                            : "border-neutral-200 bg-white text-neutral-300",
                      )}
                    >
                      {done ? (
                        <Check className="h-2.5 w-2.5" />
                      ) : current ? (
                        <Loader2 className="h-2.5 w-2.5 animate-spin" />
                      ) : (
                        <span className="h-1 w-1 rounded-full bg-current" />
                      )}
                    </span>
                    <span
                      className={cn(
                        "text-[12px] leading-4",
                        done ? "text-neutral-400" : current ? "text-[#262626]" : "text-neutral-400",
                      )}
                    >
                      {s.label}
                    </span>
                    <span className="ml-auto text-[10px] text-neutral-300">{done ? "完成" : s.detail}</span>
                  </div>
                );
              })}
            </div>
            <div className="mt-2 h-1 overflow-hidden rounded-full bg-neutral-100">
              <div
                className="h-full rounded-full bg-neutral-900 transition-[width] duration-500"
                style={{ width: `${(step / PIPELINE_STEPS.length) * 100}%` }}
              />
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

/** 课程主页的上传入口 tile：虚线卡，点开全屏浮层 */
export function UploadHomeTile() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="group flex min-h-[218px] flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-neutral-200 bg-neutral-50/40 p-5 text-center transition-all duration-300 hover:-translate-y-0.5 hover:border-neutral-300 hover:bg-neutral-50"
      >
        <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-neutral-200 bg-white text-neutral-400 transition-colors duration-300 group-hover:border-neutral-300 group-hover:text-neutral-700">
          <Plus className="h-4 w-4" />
        </span>
        <span className="text-[12px] text-neutral-500 transition-colors duration-300 group-hover:text-neutral-800">
          上传课件
        </span>
        <span className="flex items-center gap-1 text-[10px] text-neutral-400">
          <span className="rounded bg-white px-1.5 py-0.5 ring-1 ring-neutral-150">PDF</span>
          <span className="rounded bg-white px-1.5 py-0.5 ring-1 ring-neutral-150">PPTX</span>
        </span>
      </button>
      <UploadOverlay open={open} onClose={() => setOpen(false)} />
    </>
  );
}
