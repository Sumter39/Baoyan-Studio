"use client";

import { useState } from "react";
import { ChevronRight, Loader2, MessageCircleQuestion, PencilLine, Search, Wrench } from "lucide-react";
import { cn } from "@/lib/utils";
import { type ExecEntry, AI_TOOL_LABELS } from "@/lib/ai/agent/types";

/** 工件写入条目（对话区之外的正文通道）：图标与详情展示按这类工具区别于查询类 */
const isArtifactLabel = (label: string) => label === AI_TOOL_LABELS.write_doc || label === AI_TOOL_LABELS.write_chapter;

/**
 * 执行记录折叠条（ZCode 同款）：收起 = 一行摘要「工具 N 次」；展开 = 逐条工具记录。
 * live 态为流式中的实时列表（未决条目显示「进行中…」）；历史态随消息落库，可完整回看。
 */
export function ExecList({ entries, live = false }: { entries: ExecEntry[]; live?: boolean }) {
  const [open, setOpen] = useState(false);
  // 仅记录工具（询问归问答记录展示）；无工具条目则整块不出现
  const toolEntries = entries.filter((e) => e.kind === "tool");
  if (!toolEntries.length) return null;
  return (
    <div className="group/exec mb-1.5 flex min-w-0 flex-col">
      <button
        onClick={() => setOpen((v) => !v)}
        className="inline-flex max-w-full min-w-0 cursor-pointer items-center gap-2 self-start text-left text-[14px] text-neutral-500 transition-colors hover:text-neutral-700"
      >
        <Wrench size={16} className="shrink-0 text-current" />
        <span className="whitespace-nowrap font-medium">执行记录</span>
        {live ? <Loader2 size={14} className="shrink-0 animate-spin text-current" /> : null}
        <span className="font-normal">·</span>
        <span className="whitespace-nowrap font-normal tabular-nums">工具 {toolEntries.length} 次</span>
        <ChevronRight
          className={`size-4 shrink-0 text-current transition-[opacity,transform] ${open ? "rotate-90 opacity-100" : "rotate-0 opacity-0 group-hover/exec:opacity-100"}`}
        />
      </button>
      {open ? (
        <div className="ml-2 flex flex-col gap-px border-l border-neutral-200 pb-1.5 pl-3">
          {toolEntries.map((e, i) => {
            // 旧出题记录把结果存成了返回文案的字符数（如「7」），不是题量；历史消息按成功话术展示
            const legacyQuizOut =
              e.label === AI_TOOL_LABELS.generate_quiz_questions && /^\d+$/.test(e.out ?? "");
            const out = legacyQuizOut ? "已生成" : e.out;
            return (
              <div key={i} className="flex min-w-0 items-center gap-1.5 rounded-md px-1.5 py-1 text-[12px] hover:bg-black/[0.03]">
                {e.kind === "ask" ? (
                  <MessageCircleQuestion size={12} className="shrink-0 text-neutral-400" />
                ) : isArtifactLabel(e.label) ? (
                  <PencilLine size={12} className="shrink-0 text-neutral-400" />
                ) : (
                  <Search size={12} className="shrink-0 text-neutral-400" />
                )}
                {e.kind === "tool" ? <span className="w-20 shrink-0 text-neutral-700">{e.label}</span> : null}
                {e.detail && !isArtifactLabel(e.label) ? (
                  <span className="min-w-0 truncate text-neutral-400">{e.kind === "ask" ? `「${e.detail}」` : e.detail}</span>
                ) : null}
                {out ? (
                  <span
                    className={cn(
                      "ml-auto flex-none",
                      e.tone === "ok" && "text-emerald-600",
                      e.tone === "fail" && "text-red-500",
                      e.tone === "ask" && "text-blue-600",
                      !e.tone && "text-neutral-400",
                    )}
                  >
                    {out}
                  </span>
                ) : (
                  <span className="ml-auto flex-none text-neutral-300">进行中…</span>
                )}
                {e.at ? (
                  <span className="shrink-0 tabular-nums text-neutral-400/60">
                    {new Date(e.at).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}
                  </span>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
