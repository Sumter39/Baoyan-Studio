"use client";

import { Tip } from "@/components/ui/tooltip";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * 极简浮层：点击展开、点外部或 Esc 收起。
 * summary 是被点击的触发器（样式由 summaryClass 决定），children 收到 close 用于选完即关。
 * portal：面板挂到 body 并用 fixed 定位，逃出表格滚动容器等 overflow 裁剪。
 */
export function Popover({
  summary,
  summaryClass,
  title,
  summaryAriaLabel,
  panelClass,
  align = "right",
  /** 面板弹出方向：bottom = 触发器下方（默认），top = 上方，right = 右侧首行中部对齐 */
  side = "bottom",
  portal = false,
  tail = false,
  children,
}: {
  summary: ReactNode;
  summaryClass: string;
  title?: string;
  /** 触发器是纯图标时补一个无障碍名称 */
  summaryAriaLabel?: string;
  panelClass?: string;
  /** 面板贴哪一侧，默认右对齐 */
  align?: "left" | "right";
  side?: "top" | "bottom" | "right";
  /** 面板 portal 到 body：用于 overflow 会裁剪浮层的容器（如表格） */
  portal?: boolean;
  /** 面板带指向触发器的小尖角（仅 portal 生效） */
  tail?: boolean;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{
    top: number;
    left: number;
    tailX: number;
    tailY: number;
    placed: "top" | "bottom" | "right";
  } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || panelRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // portal 面板的 fixed 坐标：打开/滚动/缩放时跟随触发器，空间不够自动翻面
  useEffect(() => {
    if (!open || !portal) return;
    const update = () => {
      const r = triggerRef.current?.getBoundingClientRect();
      if (!r) return;
      const w = panelRef.current?.offsetWidth ?? 200;
      const h = panelRef.current?.offsetHeight ?? 120;
      let left = align === "right" ? r.right - w : r.left;
      left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
      let placed: "top" | "bottom" | "right" = side === "right" ? "bottom" : side;
      let top = side === "top" ? r.top - h - 4 : r.bottom + 4;
      let tailX = Math.max(12, Math.min(r.left + r.width / 2 - left, w - 12));
      let tailY = Math.max(12, Math.min(r.top + r.height / 2 - top, h - 12));
      if (side === "right" && r.right + 4 + w <= window.innerWidth - 8) {
        const panel = panelRef.current;
        const panelTop = panel?.getBoundingClientRect().top ?? 0;
        const firstItem = panel?.querySelector<HTMLElement>('[role="menuitem"], button');
        const itemRect = firstItem?.getBoundingClientRect();
        const firstItemCenter = itemRect ? itemRect.top - panelTop + itemRect.height / 2 : h / 2;
        left = r.right + 4;
        top = Math.max(8, Math.min(r.top + r.height / 2 - firstItemCenter, window.innerHeight - h - 8));
        placed = "right";
        tailX = 0;
        tailY = Math.max(12, Math.min(r.top + r.height / 2 - top, h - 12));
      } else if (placed === "bottom" && top + h > window.innerHeight - 8) {
        top = Math.max(8, r.top - h - 4);
        placed = "top";
        tailX = Math.max(12, Math.min(r.left + r.width / 2 - left, w - 12));
        tailY = h - 12;
      } else if (placed === "top" && top < 8) {
        top = Math.min(r.bottom + 4, window.innerHeight - h - 8);
        placed = "bottom";
        tailX = Math.max(12, Math.min(r.left + r.width / 2 - left, w - 12));
        tailY = 12;
      }
      setPos({ top, left, tailX, tailY, placed });
    };
    update();
    const raf = requestAnimationFrame(update);
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
    };
  }, [open, portal, align, side]);

  const panel = (
    <div
      ref={panelRef}
      className={
        portal
          ? `fixed z-[80] ${tail ? "" : "overflow-hidden"} rounded-lg border border-border-subtle bg-white p-1 shadow-[0_8px_24px_#00000014] ${
              tail && pos ? "popconfirm-in" : ""
            } ${panelClass ?? ""}`
          : `absolute z-40 overflow-hidden rounded-lg border border-border-subtle bg-white p-1 shadow-[0_8px_24px_#00000014] ${
              side === "right"
                ? "left-full top-1/2 ml-1 -translate-y-1/2"
                : side === "top"
                  ? "bottom-full mb-1"
                  : "top-full mt-1"
            } ${side === "right" ? "" : align === "left" ? "left-0" : "right-0"} ${panelClass ?? ""}`
      }
      style={
        portal
          ? {
              top: pos?.top ?? 0,
              left: pos?.left ?? 0,
              visibility: pos ? "visible" : "hidden",
              transformOrigin: tail && pos
                ? pos.placed === "right"
                  ? `0px ${pos.tailY}px`
                  : `${pos.tailX}px ${pos.placed === "bottom" ? "0" : "100%"}`
                : undefined,
            }
          : undefined
      }
    >
      {portal && tail && pos ? (
        <span
          aria-hidden="true"
          className={`absolute size-2.5 rotate-45 bg-white border-border-subtle ${
            pos.placed === "right"
              ? "border-l border-b"
              : pos.placed === "bottom"
                ? "border-l border-t"
                : "border-r border-b"
          }`}
          style={{
            left: pos.placed === "right" ? -5 : pos.tailX - 5,
            top: pos.placed === "right" ? pos.tailY - 5 : pos.placed === "bottom" ? -5 : undefined,
            bottom: pos.placed === "top" ? -5 : undefined,
          }}
        />
      ) : null}
      {children(() => setOpen(false))}
    </div>
  );

  return (
    <div ref={ref} className="relative shrink-0">
      <Tip label={title}>
        <button
          ref={triggerRef}
          type="button"
          aria-label={summaryAriaLabel}
          onClick={() => setOpen((v) => !v)}
          className={summaryClass}
        >
          {summary}
        </button>
      </Tip>
      {open ? (portal ? createPortal(panel, document.body) : panel) : null}
    </div>
  );
}

/** 浮层里的一行选项 */
export const popoverOption =
  "block w-full truncate rounded px-2 py-1 text-left text-[12px] transition-colors hover:bg-neutral-100";
