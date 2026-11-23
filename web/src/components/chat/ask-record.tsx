"use client";

import { useState } from "react";
import { ChevronRight, MessageCircleQuestion } from "lucide-react";
import { type ExecEntry } from "@/lib/ai/agent/types";

/**
 * 问答记录（ZCode 同款）：从当轮 exec 的 ask 条目渲染「已询问 N 个问题」折叠条，
 * 展开为「问题（加重）→ 回答（灰字）」对；与思考块/问答卡同一套缩进视觉。
 */
export function AskRecord({ entries }: { entries: ExecEntry[] }) {
  const [open, setOpen] = useState(true);
  const pairs = entries.filter((e) => e.kind === "ask");
  if (!pairs.length) return null;
  return (
    <div className="group/q flex min-w-0 flex-col">
      <button
        onClick={() => setOpen((v) => !v)}
        className="inline-flex max-w-full min-w-0 cursor-pointer items-center gap-2 self-start text-left text-[14px] text-neutral-500 transition-colors hover:text-neutral-700"
      >
        <MessageCircleQuestion size={15} className="shrink-0" />
        <span className="whitespace-nowrap">已询问 {pairs.length} 个问题</span>
        <ChevronRight
          className={`size-4 shrink-0 text-current transition-[opacity,transform] ${open ? "rotate-90 opacity-100" : "rotate-0 opacity-0 group-hover/q:opacity-100"}`}
        />
      </button>
      {open ? (
        <div className="ml-2 mt-2 space-y-2.5 border-l border-neutral-200 pl-3.5">
          {pairs.map((e, i) => (
            <div key={i}>
              <p className="text-[14px] font-medium leading-[1.625] text-neutral-800">{e.detail}</p>
              <p className="mt-0.5 text-[14px] leading-[1.625] text-neutral-500">{(e.out ?? "").replace(/^已回答：/, "")}</p>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
