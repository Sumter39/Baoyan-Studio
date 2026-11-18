"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { MessageSquarePlus } from "lucide-react";
import { toast } from "sonner";
import { contentParagraphs } from "@/features/writer/doc-diff";
import type { QuoteSelection } from "@/lib/statement";

/** 划选摘录限额（ZCode 同款） */
const MAX_COUNT = 8;
const MAX_ONE = 8000;
const MAX_TOTAL = 16000;

type QuotePick = { x: number; y: number; text: string; label: string; context?: string };

/**
 * 划选摘录（仿 ZCode）：思考/产出卡/对话说明/右侧正文中选中文字 → 只引用选中片段。
 * 对话本身已压入全文，摘录的作用是精确定位段落，故带上在当前稿中的段落号。
 * 返回 selections（随下一条指令完整注入）与浮条节点（浮条自行 portal 到 body）。
 */
export function useQuoteExcerpt(content: string) {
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
          label:
            host.dataset.quoteSource === "thought"
              ? "思考摘录"
              : host.dataset.quoteSource === "result"
                ? "产出摘录"
                : host.dataset.quoteSource === "note"
                  ? "对话摘录"
                  : "正文摘录",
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

  /** 摘录能对上当前稿的第几段（AI 以【引用内容】的段落号为位置锚点） */
  const matchPara = (text: string): number | null => {
    const paras = contentParagraphs(content);
    const probe = text.replace(/\s+/g, "").slice(0, 20);
    const idx = paras.findIndex((p) => p.replace(/\s+/g, "").includes(probe));
    return idx >= 0 ? idx + 1 : null;
  };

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
    addSelection(quotePick.text, quotePick.label, matchPara(quotePick.text), quotePick.context);
  };

  const removeSelection = (id: string) => setSelections((cur) => cur.filter((s) => s.id !== id));
  const clearSelections = () => setSelections([]);

  /** 划选浮条：只引用选中的片段（带段落号定位） */
  const quotePickBar = quotePick
    ? createPortal(
        <div
          className="fixed z-[80] flex -translate-x-1/2 items-center rounded-lg border border-border-subtle bg-white px-1 py-1 shadow-md"
          style={{ left: quotePick.x, top: quotePick.y }}
          onMouseDown={(e) => e.preventDefault()}
        >
          <button
            onClick={addExcerpt}
            className="flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] text-content-default transition-colors hover:bg-neutral-100"
          >
            <MessageSquarePlus size={12} />
            添加到对话
          </button>
        </div>,
        document.body,
      )
    : null;

  return { selections, removeSelection, clearSelections, quotePickBar };
}
