"use client";

import { CircleSlash, History, PencilLine } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * 系统事件行（ZCode 式）：居中字 + 两侧细线。
 * 编辑翠绿 / 恢复琥珀 / 中止红（ZCode workStatus.interrupted 同语义）；图标随语义走。
 */
export function EventLine({ text, tone }: { text: string; tone: "edit" | "restore" | "stop" }) {
  return (
    <div className="flex min-w-0 flex-col">
      <div
        className={cn(
          "flex items-center gap-2 text-[12px]",
          tone === "restore" ? "text-amber-600" : tone === "stop" ? "text-red-500" : "text-emerald-600",
        )}
      >
        <span className="h-px flex-1 bg-neutral-200/70" />
        {tone === "restore" ? (
          <History size={12} className="shrink-0" />
        ) : tone === "stop" ? (
          <CircleSlash size={12} className="shrink-0" />
        ) : (
          <PencilLine size={12} className="shrink-0" />
        )}
        <span className="shrink-0">{text}</span>
        <span className="h-px flex-1 bg-neutral-200/70" />
      </div>
    </div>
  );
}
