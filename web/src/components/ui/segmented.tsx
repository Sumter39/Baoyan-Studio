"use client";

import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { cn } from "@/lib/utils";

/**
 * 单筛选分段控件（BoardUI segmented-control 口径）：浅灰轨道 p-1、10px 外圆角；
 * 白色滑块圆角 6px、1px 下阴影，选中态靠滑块 + 中等字重；200ms 位移。
 * 选中项是唯一 Tab 停靠点，方向键移焦点、空格/回车切换。
 * sm = 24px 行高（外高 32，题库面板用）；md = 28px 行高（外高 36，与 h-9 筛选/按钮齐平）。
 */
export function Segmented<T extends string>({
  value,
  items,
  onChange,
  label,
  size = "sm",
  className,
}: {
  value: T;
  items: { key: T; label: React.ReactNode; count?: number }[];
  onChange: (value: T) => void;
  label?: string;
  size?: "sm" | "md";
  className?: string;
}) {
  const itemRefs = useRef<Partial<Record<T, HTMLButtonElement | null>>>({});
  const [thumb, setThumb] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    const measure = () => {
      const el = itemRefs.current[value];
      if (!el) return;
      setThumb({
        left: el.offsetLeft,
        top: el.offsetTop,
        width: el.offsetWidth,
        height: el.offsetHeight,
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    for (const node of Object.values(itemRefs.current) as (HTMLButtonElement | null)[]) {
      if (node) observer.observe(node);
    }
    let frame = 0;
    if (!ready) frame = requestAnimationFrame(() => setReady(true));
    return () => {
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [value, ready, items.length]);

  const focusAt = (index: number) => {
    const key = items[index]?.key;
    if (key !== undefined) itemRefs.current[key]?.focus();
  };

  const moveFocus = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = items.length - 1;
    let target = -1;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") target = index === last ? 0 : index + 1;
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") target = index === 0 ? last : index - 1;
    else if (event.key === "Home") target = 0;
    else if (event.key === "End") target = last;
    if (target >= 0) {
      event.preventDefault();
      focusAt(target);
    }
  };

  const md = size === "md";

  return (
    <div
      role="group"
      aria-label={label}
      className={cn("relative inline-flex items-start gap-0.5 rounded-[10px] bg-neutral-100 p-1", className)}
    >
      {thumb && (
        <span
          aria-hidden
          className="pointer-events-none absolute left-0 top-0 rounded-md bg-white shadow-[0_1px_0_rgb(0_0_0_/_0.16)]"
          style={{
            transform: `translate(${thumb.left}px, ${thumb.top}px)`,
            width: thumb.width,
            height: thumb.height,
            transition: ready ? "transform 200ms ease, width 200ms ease, height 200ms ease" : "none",
          }}
        />
      )}
      {items.map((item, index) => {
        const on = item.key === value;
        return (
          <button
            key={item.key}
            ref={(el) => {
              itemRefs.current[item.key] = el;
            }}
            type="button"
            aria-pressed={on}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(item.key)}
            onKeyDown={(event) => moveFocus(event, index)}
            className={cn(
              "relative z-10 inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-md transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900/25",
              md ? "h-7 px-3.5 text-[12.5px]" : "h-6 px-2.5 text-[11px]",
              on ? "font-medium text-neutral-900" : "text-neutral-500 hover:text-neutral-900",
            )}
          >
            {item.label}
            {item.count !== undefined && (
              <span className={cn("text-[10px] tabular-nums", on ? "text-neutral-400" : "text-neutral-400/80")}>
                {item.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}