"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { MessageSquarePlus } from "lucide-react";
import { toast } from "@/lib/toast";
import { type QuoteSelection } from "@/lib/ai/agent/types";

/** 划选摘录限额（ZCode 同款） */
const MAX_COUNT = 8;
const MAX_ONE = 8000;
const MAX_TOTAL = 16000;

type QuotePick = { x: number; y: number; text: string; label: string; context?: string };

/** data-quote-source → 来源标签（浮条与引用芯片共用） */
const SOURCE_LABELS: Record<string, string> = {
  thought: "思考摘录",
  result: "产出摘录",
  note: "对话摘录",
  doc: "正文摘录",
  chapter: "章节摘录",
};

/**
 * 划选摘录（仿 ZCode）：带 data-quote-source 的区域内选中文字 → 浮条「添加到对话」。
 * 返回 selections（随下一条指令完整注入）与浮条节点（浮条自行 portal 到 body）。
 * matchPara 可选：把摘录对齐到正文段落号（writer 用作位置锚点）；不传则 para 恒 null。
 */
export function useQuoteExcerpt(opts?: { matchPara?: (text: string) => number | null }) {
  const [selections, setSelections] = useState<QuoteSelection[]>([]);
  const [quotePick, setQuotePick] = useState<QuotePick | null>(null);

  useEffect(() => {
    const onUp = () => {
      window.setTimeout(() => {
        const sel = window.getSelection();
        const text = sel?.toString().replace(/\s+/g, " ").trim() ?? "";
        if (!sel || sel.isCollapsed || !text) {
          setQuotePick(null);
          return;
        }
        const anchor = sel.anchorNode instanceof Element ? sel.anchorNode : sel.anchorNode?.parentElement;
        const host = anchor?.closest("[data-quote-source]") as HTMLElement | null;
        if (!host) {
          setQuotePick(null);
          return;
        }
        // 正文摘录不带上下文（当前稿全文已随 prompt 注入）；其余摘录带 ±90 字就近窗口，供模型理解位置周边
        const srcText = (host.textContent || "").replace(/\s+/g, " ").trim();
        const at = srcText.indexOf(text);
        const context =
          host.dataset.quoteSource === "doc"
            ? undefined
            : srcText.slice(Math.max(0, at - 90), Math.min(srcText.length, at + text.length + 90)).trim() || undefined;
        const rect = sel.getRangeAt(0).getBoundingClientRect();
        setQuotePick({
          x: Math.min(Math.max(rect.left + rect.width / 2, 70), window.innerWidth - 70),
          y: Math.max(8, rect.top - 34),
          text,
          context,
          label: SOURCE_LABELS[host.dataset.quoteSource ?? ""] ?? "摘录",
        });
      }, 0);
    };
    const onHide = () => setQuotePick(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setQuotePick(null);
    };
    document.addEventListener("mouseup", onUp);
    document.addEventListener("scroll", onHide, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mouseup", onUp);
      document.removeEventListener("scroll", onHide, true);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  const addSelection = (text: string, label: string, para: number | null, context?: string) => {
    const t = text.trim();
    if (!t) return;
    if (t.length > MAX_ONE) {
      toast.error("单条引用最多 8,000 字");
      return;
    }
    if (selections.some((s) => s.text === t && s.para === para)) return;
    if (selections.length >= MAX_COUNT) {
      toast.error("最多可添加 8 条引用");
      return;
    }
    if (selections.reduce((n, s) => n + s.text.length, 0) + t.length > MAX_TOTAL) {
      toast.error("引用总计最多 16,000 字");
      return;
    }
    const id = typeof crypto < "u" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setSelections([...selections, { id, label, text: t, para, context }]);
  };

  const addExcerpt = () => {
    // 多选流：添加后保留选区与浮条，便于继续圈选；重复文本静默跳过
    if (!quotePick) return;
    const para = opts?.matchPara ? opts.matchPara(quotePick.text) : null;
    addSelection(quotePick.text, quotePick.label, para, quotePick.context);
  };

  const removeSelection = (id: string) => setSelections((cur) => cur.filter((s) => s.id !== id));
  const clearSelections = () => setSelections([]);

  /** 划选浮条：只引用选中的片段（带段落号定位） */
  const quotePickBar = quotePick
    ? createPortal(
        <button
          type="button"
          onClick={addExcerpt}
          className="fixed z-[80] flex -translate-x-1/2 items-center gap-[7px] rounded-lg border border-border-subtle bg-white px-[14px] py-[9px] text-[12.5px] font-medium leading-none tracking-[0.01em] text-neutral-900 shadow-lg transition-colors hover:bg-neutral-100"
          style={{ left: quotePick.x, top: quotePick.y }}
          onMouseDown={(e) => e.preventDefault()}
        >
          <MessageSquarePlus size={13} />
          添加到对话
        </button>,
        document.body,
      )
    : null;

  return { selections, removeSelection, clearSelections, quotePickBar };
}
