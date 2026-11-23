"use client";

import { useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";

/**
 * 产出卡结果区外壳（writer ResultDiff 抽壳，对话区通用）：收起 = 「{label} +N −M N 字 >」窄条；
 * 展开 = 「对比 / 正文」双视图 + 限高滚动容器。open/onToggle 受控（writer 挂消息互斥态，课程卡本地自管），
 * 视图内容由调用方注入（HTML 块 / Markdown 渲染各自实现），增删块数与字数也由调用方按各自口径算好传入。
 */
export function ResultCard({
  label,
  add,
  del,
  words,
  open,
  onToggle,
  diffView,
  fullView,
}: {
  label: string;
  add: number;
  del: number;
  words: number;
  open: boolean;
  onToggle: () => void;
  diffView: ReactNode;
  fullView: ReactNode;
}) {
  const [view, setView] = useState<"diff" | "text">("diff");
  return (
    <div className="min-w-0">
      <button
        onClick={onToggle}
        className={`flex w-full items-center gap-2 bg-black/[0.035] px-3 py-1.5 text-[12px] text-neutral-600 transition-colors hover:bg-black/[0.06] hover:text-neutral-800 ${
          open ? "rounded-t-lg" : "rounded-lg"
        }`}
      >
        <span>{label}</span>
        <span className="tabular-nums text-emerald-600">+{add}</span>
        <span className="tabular-nums text-red-500">−{del}</span>
        <span className="ml-auto shrink-0 tabular-nums">{words} 字</span>
        <ChevronRight className={`size-3.5 shrink-0 transition-transform ${open ? "rotate-90" : ""}`} />
      </button>
      {open ? (
        <div className="rounded-b-lg border-x border-b border-neutral-200/80 bg-white">
          <div className="flex items-center gap-1 border-b border-neutral-100 px-2 py-1.5">
            {(["diff", "text"] as const).map((v) => (
              <button
                key={v}
                onClick={() => setView(v)}
                className={`rounded-md px-2 py-0.5 text-[11px] transition-colors ${
                  view === v ? "bg-neutral-200/80 text-neutral-800" : "text-neutral-400 hover:text-neutral-700"
                }`}
              >
                {v === "diff" ? "对比" : "正文"}
              </button>
            ))}
          </div>
          <div data-quote-source="result" className="max-h-72 overflow-auto scroll-inset-b px-3 py-2.5">
            {view === "diff" ? diffView : fullView}
          </div>
        </div>
      ) : null}
    </div>
  );
}
