"use client";

import { useMemo } from "react";
import { ResultCard } from "@/components/chat/result-card";
import { canonDocBlocks, diffDocBlocks, docWords } from "@/lib/doc-html";

/**
 * 产出卡的结果区（writer 侧）：展开后「对比 / 正文」双视图——对比 = 与上一稿的块级 diff（同版本图谱详情面板的渲染），
 * 正文 = 该版全文的干净渲染（与右栏正文同排版，可划选摘录）。壳在公共层 components/chat/result-card。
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
  const blocks = useMemo(() => diffDocBlocks(prev ?? "", content), [prev, content]);
  const add = blocks.filter((b) => b.type === "add").length;
  const del = blocks.filter((b) => b.type === "del").length;
  const words = useMemo(() => docWords(content), [content]);
  // 正文视图与对比视图同一套块渲染（canon 规范块 + 相同段距），段距不再随存储 HTML 里的换行走
  const fullBlocks = useMemo(() => canonDocBlocks(content), [content]);
  return (
    <ResultCard
      label="邮件"
      add={add}
      del={del}
      words={words}
      open={open}
      onToggle={onToggle}
      diffView={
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
      }
      fullView={
        <div className="flex flex-col gap-2.5 text-[14px] leading-[1.625] text-neutral-800 [&_p]:m-0 [&_strong]:font-semibold">
          {fullBlocks.map((html, i) => (
            <div key={i} dangerouslySetInnerHTML={{ __html: html }} />
          ))}
        </div>
      }
    />
  );
}
