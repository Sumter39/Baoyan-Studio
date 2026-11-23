"use client";

import katex from "katex";
import { useMemo, useState } from "react";
import { cn } from "@/lib/utils";

const segmentBtn = (on: boolean) =>
  cn(
    "h-6 rounded px-2 text-[11.5px] transition-colors",
    on ? "bg-white text-[#171717] shadow-xs" : "text-neutral-500 hover:text-neutral-700",
  );

const primaryBtn =
  "flex h-8 items-center justify-center gap-1.5 rounded-lg bg-neutral-900 px-3 text-[12px] font-medium text-white transition-colors hover:bg-neutral-700 disabled:opacity-50";

export function FormulaPanel({ onInsert }: { onInsert: (tex: string, display: boolean) => void }) {
  const [tex, setTex] = useState("");
  const [display, setDisplay] = useState(false);
  const html = useMemo(() => {
    if (!tex.trim()) return "";
    try {
      return katex.renderToString(tex, { displayMode: display, throwOnError: false, strict: false });
    } catch {
      return "";
    }
  }, [tex, display]);

  return (
    <div className="w-[360px] max-w-[calc(100vw-16px)] p-2.5">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[12px] font-medium text-[#171717]">插入公式</span>
        <div className="flex items-center gap-0.5 rounded-md bg-neutral-100 p-0.5">
          <button type="button" className={segmentBtn(!display)} onClick={() => setDisplay(false)}>
            行内
          </button>
          <button type="button" className={segmentBtn(display)} onClick={() => setDisplay(true)}>
            行间
          </button>
        </div>
      </div>
      <textarea
        autoFocus
        value={tex}
        onChange={(e) => setTex(e.target.value)}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && tex.trim()) onInsert(tex.trim(), display);
        }}
        placeholder="例如 \frac{a}{b} 或 \sum_{i=1}^{n} i^2"
        spellCheck={false}
        style={{ fontFamily: 'var(--font-geist-mono), Consolas, "Microsoft YaHei", monospace' }}
        className="h-20 w-full resize-none rounded-md border border-neutral-200 bg-white p-2 text-[12px] leading-5 text-neutral-700 outline-none placeholder:text-neutral-300 focus:border-neutral-300"
      />
      <div className="mt-2 flex min-h-12 items-center justify-center overflow-x-auto rounded-md bg-neutral-50 px-2 py-2 text-[13px] text-neutral-700">
        {html ? (
          <span dangerouslySetInnerHTML={{ __html: html }} />
        ) : (
          <span className="text-[11.5px] text-neutral-300">预览</span>
        )}
      </div>
      <div className="mt-2 flex justify-end">
        <button type="button" disabled={!tex.trim()} className={primaryBtn} onClick={() => onInsert(tex.trim(), display)}>
          插入
        </button>
      </div>
    </div>
  );
}
