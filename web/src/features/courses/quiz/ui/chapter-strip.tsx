"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { cn } from "@/lib/utils";
import { CountNumber, MiniRing } from "./viz";

export type ChapterCell = {
  id: number;
  title: string;
  value: number;
  total: number;
  pct: number;
  color: string;
};

/** 章节横条：章节再多也只在一条线上滑，箭头与两侧渐隐只在有溢出时出现。 */
export function ChapterStrip({
  cells,
  current,
  onPick,
}: {
  cells: ChapterCell[];
  current: number;
  onPick: (id: number) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ left: false, right: false });
  const glide = useRef<number | null>(null);

  /** 自绘缓动滚动：原生 smooth 在中短距离上观感生硬，这里用快起慢落的曲线。 */
  const glideTo = (left: number) => {
    const el = scroller.current;
    if (!el) return;
    if (glide.current) cancelAnimationFrame(glide.current);
    const max = el.scrollWidth - el.clientWidth;
    const to = Math.max(0, Math.min(max, left));
    const from = el.scrollLeft;
    const dist = to - from;
    if (Math.abs(dist) < 1) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      el.scrollLeft = to;
      return;
    }
    const duration = Math.min(720, 260 + Math.abs(dist) * 0.55);
    const started = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - started) / duration);
      const eased = 1 - Math.pow(1 - p, 5);
      el.scrollLeft = from + dist * eased;
      glide.current = p < 1 ? requestAnimationFrame(tick) : null;
    };
    glide.current = requestAnimationFrame(tick);
  };

  useEffect(
    () => () => {
      if (glide.current) cancelAnimationFrame(glide.current);
    },
    [],
  );

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const measure = () => {
      setEdge({
        left: el.scrollLeft > 4,
        right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4,
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    el.addEventListener("scroll", measure, { passive: true });
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", measure);
    };
  }, [cells.length]);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const target = el.querySelector<HTMLElement>(`[data-chapter="${current}"]`);
    if (!target) return;
    const start = target.offsetLeft;
    const end = start + target.offsetWidth;
    const pad = 44;
    if (start < el.scrollLeft + pad || end > el.scrollLeft + el.clientWidth - pad) {
      glideTo(start - (el.clientWidth - target.offsetWidth) / 2);
    }
  }, [current, cells.length]);

  const nudge = (dir: -1 | 1) => {
    const el = scroller.current;
    if (!el) return;
    glideTo(el.scrollLeft + dir * Math.max(200, el.clientWidth * 0.72));
  };

  return (
    <div className="relative mt-4 border-t border-neutral-200 pt-3">
      <div
        ref={scroller}
        className="flex gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {cells.map((cell) => {
          const on = cell.id === current;
          return (
            <button
              key={cell.id}
              type="button"
              data-chapter={cell.id}
              onClick={() => onPick(cell.id)}
              aria-current={on ? "true" : undefined}
              onPointerMove={(event) => {
                const el = event.currentTarget;
                const rect = el.getBoundingClientRect();
                el.style.setProperty("--mx", `${event.clientX - rect.left}px`);
                el.style.setProperty("--my", `${event.clientY - rect.top}px`);
              }}
              className={cn(
                "group quiz-chapter-motion relative flex w-[156px] shrink-0 items-center gap-2.5 overflow-hidden rounded-lg border-[0.5px] border-transparent px-2.5 py-2 text-left",
                on
                  ? "bg-[#faf7f0] shadow-[inset_0_0_0_1px_#e8ddc9] hover:-translate-y-px"
                  : "hover:-translate-y-px hover:bg-neutral-50 hover:shadow-[inset_0_0_0_1px_#ececec] active:translate-y-0",
              )}
            >
              {/* 跟手柔光：坐标写进 CSS 变量，pointermove 不触发 React 重渲染 */}
              <span
                aria-hidden
                className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-[180ms] group-hover:opacity-100"
                style={{
                  background:
                    "radial-gradient(150px circle at var(--mx, 50%) var(--my, 50%), rgba(255,255,255,0.72), transparent 72%)",
                }}
              />
              <span className="relative z-10 shrink-0 transition-transform duration-300 group-hover:scale-105">
                <MiniRing pct={cell.pct} color={cell.color} />
              </span>
              <span className="relative z-10 min-w-0 flex-1">
                <span
                  className={cn(
                    "block truncate text-[11px] leading-4",
                    on ? "font-medium text-neutral-900" : "text-neutral-500",
                  )}
                >
                  {cell.title}
                </span>
                <span className="quiz-serif mt-0.5 block text-[11px] tabular-nums leading-none text-neutral-400">
                  <CountNumber value={cell.value} />/{cell.total}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      {edge.left && (
        <>
          <div className="pointer-events-none absolute inset-y-0 left-0 z-20 w-16 bg-gradient-to-r from-white from-50% to-transparent" />
          <button
            type="button"
            aria-label="向前翻章节"
            onClick={() => nudge(-1)}
            className="absolute left-1 top-1/2 z-20 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full border-[0.5px] border-neutral-200 bg-white text-neutral-500 shadow-xs transition-[color,border-color,transform,translate] hover:-translate-x-0.5 hover:border-neutral-300 hover:text-neutral-900"
          >
            <ChevronLeft size={13} />
          </button>
        </>
      )}
      {edge.right && (
        <>
          <div className="pointer-events-none absolute inset-y-0 right-0 z-20 w-16 bg-gradient-to-l from-white from-50% to-transparent" />
          <button
            type="button"
            aria-label="向后翻章节"
            onClick={() => nudge(1)}
            className="absolute right-1 top-1/2 z-20 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full border-[0.5px] border-neutral-200 bg-white text-neutral-500 shadow-xs transition-[color,border-color,transform,translate] hover:translate-x-0.5 hover:border-neutral-300 hover:text-neutral-900"
          >
            <ChevronRight size={13} />
          </button>
        </>
      )}
    </div>
  );
}
