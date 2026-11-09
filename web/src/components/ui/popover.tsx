"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * 极简浮层：点击展开、点外部或 Esc 收起。
 * summary 是被点击的触发器（样式由 summaryClass 决定），children 收到 close 用于选完即关。
 */
export function Popover({
  summary,
  summaryClass,
  title,
  panelClass,
  align = "right",
  /** 面板弹出方向：bottom = 触发器下方（默认），top = 上方（贴底的撰写栏用） */
  side = "bottom",
  children,
}: {
  summary: ReactNode;
  summaryClass: string;
  title?: string;
  panelClass?: string;
  /** 面板贴哪一侧，默认右对齐 */
  align?: "left" | "right";
  side?: "top" | "bottom";
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative shrink-0">
      <button type="button" title={title} onClick={() => setOpen((v) => !v)} className={summaryClass}>
        {summary}
      </button>
      {open ? (
        <div
          className={`absolute z-40 overflow-hidden rounded-lg border border-border-subtle bg-white p-1 shadow-[0_8px_24px_#00000014] ${
            side === "top" ? "bottom-full mb-1" : "top-full mt-1"
          } ${align === "left" ? "left-0" : "right-0"} ${panelClass ?? ""}`}
        >
          {children(() => setOpen(false))}
        </div>
      ) : null}
    </div>
  );
}

/** 浮层里的一行选项 */
export const popoverOption =
  "block w-full truncate rounded px-2 py-1 text-left text-[12px] transition-colors hover:bg-neutral-100";
