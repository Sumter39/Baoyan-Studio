"use client";

import type { PointerEvent as ReactPointerEvent } from "react";

/**
 * 三栏分隔条：仅作拖拽把手（视觉分隔由板块圆角与发丝边框承担，不画常驻竖线、无悬停反馈）。
 * 拖拽中的 2px 蓝线位置按接缝两侧形态定：两侧都是卡（卡—缝—卡）才有缝，线居中；
 * 只有一侧是卡就没有缝，用 line="start"/"end" 把线贴在卡片边线上。
 */
export function PaneSash({ active, onDown, line = "center" }: { active: boolean; onDown: (e: ReactPointerEvent<HTMLDivElement>) => void; line?: "center" | "start" | "end" }) {
  const linePos = line === "start" ? "left-0" : line === "end" ? "right-0" : "inset-x-0 mx-auto";
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      onPointerDown={onDown}
      className="relative w-2 shrink-0 cursor-col-resize"
    >
      {active ? <div className={`absolute inset-y-0 ${linePos} w-0.5 rounded-full bg-blue-500`} /> : null}
    </div>
  );
}
