"use client";

import { useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { canonDocBlocks, diffDocBlocks, docWords } from "@/lib/doc-html";

/**
 * 产出卡的结果区：展开后「对比 / 正文」双视图——对比 = 与上一稿的块级 diff（同版本图谱详情面板的渲染），
 * 正文 = 该版全文的干净渲染（与右栏正文同排版，可划选摘录）。
 * 收起为一条窄条；展开为普通流内区块（同思考块的展开方式），限高内滚——不遮盖后续消息，
 * 对话流整体高度不因浮层溢出变化，滚动条空间由容器的 scrollbar-gutter 预留。
 */
export function ResultDiff({
  open,
  onToggle,
  prev,
  content,
}: {
  open: boolean;
  onToggle: () => void;
  prev: string | null;
  content: string;
}) {
  const [view, setView] = useState<"diff" | "text">("diff");
  const blocks = useMemo(() => diffDocBlocks(prev ?? "", content), [prev, content]);
  const add = blocks.filter((b) => b.type === "add").length;
  const del = blocks.filter((b) => b.type === "del").length;
  const words = useMemo(() => docWords(content), [content]);
  // 正文视图与对比视图同一套块渲染（canon 规范块 + 相同段距），段距不再随存储 HTML 里的换行走
  const fullBlocks = useMemo(() => canonDocBlocks(content), [content]);
  return (
    <div className="min-w-0">
      <button
        onClick={onToggle}
        className={`flex w-full items-center gap-2 bg-black/[0.035] px-3 py-1.5 text-[12px] text-neutral-600 transition-colors hover:bg-black/[0.06] hover:text-neutral-800 ${
          open ? "rounded-t-lg" : "rounded-lg"
        }`}
      >
        <span>邮件</span>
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
                className={cn(
                  "rounded-md px-2 py-0.5 text-[11px] transition-colors",
                  view === v ? "bg-neutral-200/80 text-neutral-800" : "text-neutral-400 hover:text-neutral-700",
                )}
              >
                {v === "diff" ? "对比" : "正文"}
              </button>
            ))}
          </div>
          <div
            data-quote-source="result"
            className="max-h-72 overflow-auto scroll-inset-b px-3 py-2.5"
          >
            {view === "diff" ? (
              <div className="flex flex-col gap-2.5 text-[14px] leading-[1.625] text-neutral-800 [&_p]:m-0">
                {blocks.map((h, i) =>
                  h.type === "add" ? (
                    <div
                      key={i}
                      className="-mx-1 rounded bg-emerald-50 px-1.5 py-1 text-neutral-800"
                      dangerouslySetInnerHTML={{ __html: h.html }}
                    />
                  ) : h.type === "del" ? (
                    <div
                      key={i}
                      className="-mx-1 rounded bg-red-50/70 px-1.5 py-1 text-neutral-400 [&_p]:line-through [&_p]:decoration-red-300 [&_p]:text-neutral-400"
                      dangerouslySetInnerHTML={{ __html: h.html }}
                    />
                  ) : (
                    <div key={i} dangerouslySetInnerHTML={{ __html: h.html }} />
                  ),
                )}
              </div>
            ) : (
              <div className="flex flex-col gap-2.5 text-[14px] leading-[1.625] text-neutral-800 [&_p]:m-0 [&_strong]:font-semibold">
                {fullBlocks.map((html, i) => (
                  <div key={i} dangerouslySetInnerHTML={{ __html: html }} />
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
