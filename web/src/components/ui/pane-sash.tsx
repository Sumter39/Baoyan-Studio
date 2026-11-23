"use client";

import type { PointerEvent as ReactPointerEvent } from "react";
import { cn } from "@/lib/utils";

/** 三栏分隔条：仅作拖拽把手（视觉分隔由板块圆角与底色差承担，不画竖线）；拖拽中显示蓝色反馈条 */
export function PaneSash({ active, onDown }: { active: boolean; onDown: (e: ReactPointerEvent<HTMLDivElement>) => void }) {
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      onPointerDown={onDown}
      className={cn("group relative w-3 shrink-0 cursor-col-resize", active && "bg-blue-50/70")}
    >
      {active ? <div className="absolute inset-y-0 left-1/2 w-1 -translate-x-1/2 rounded-full bg-blue-500" /> : null}
    </div>
  );
}
