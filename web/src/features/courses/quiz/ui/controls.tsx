"use client";

import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { cn } from "@/lib/utils";
import { DIFFICULTY_LABEL } from "./gen-plan";

/** 页内主导航：文字标签 + 滑动墨线；计数跟在标签后，弱于标签本身。 */
export function UnderlineTabs<T extends string>({
  value,
  items,
  onChange,
  className,
}: {
  value: T;
  items: { key: T; label: string; count?: number }[];
  onChange: (value: T) => void;
  className?: string;
}) {
  const itemRefs = useRef<Partial<Record<T, HTMLButtonElement | null>>>({});
  const [bar, setBar] = useState<{ left: number; width: number } | null>(null);
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    const el = itemRefs.current[value];
    if (!el) return;
    const measure = () => setBar({ left: el.offsetLeft, width: el.offsetWidth });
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

  return (
    <div className={cn("relative flex shrink-0 items-center gap-1 self-stretch", className)}>
      {items.map((item) => {
        const on = item.key === value;
        return (
          <button
            key={item.key}
            ref={(el) => {
              itemRefs.current[item.key] = el;
            }}
            type="button"
            aria-current={on ? "page" : undefined}
            onClick={() => onChange(item.key)}
            className={cn(
              "relative flex items-center gap-1.5 whitespace-nowrap px-2 text-[12.5px] transition-colors duration-150",
              on ? "font-medium text-stone-900" : "text-stone-500 hover:text-stone-800",
            )}
          >
            {item.label}
            {item.count !== undefined && (
              <span
                className={cn(
                  "hidden tabular-nums text-[10px] sm:inline",
                  on ? "text-stone-400" : "text-stone-400/80",
                )}
              >
                {item.count}
              </span>
            )}
          </button>
        );
      })}
      {bar && (
        <span
          aria-hidden
          className="pointer-events-none absolute bottom-0 h-[2px] rounded-full bg-stone-900"
          style={{
            left: bar.left,
            width: bar.width,
            transition: ready ? "left 240ms cubic-bezier(0.22,1,0.36,1), width 240ms cubic-bezier(0.22,1,0.36,1)" : "none",
          }}
        />
      )}
    </div>
  );
}

/** 难度三档：绿 / 沙 / 红逐档升温，选中时的动效也逐档加重（软落 → 弹入 → 冲击）。 */
const DIFFICULTY_TONE: Record<
  1 | 2 | 3,
  { thumb: string; text: string; idle: string; ring: string; glow: string; ease: string; duration: number; textAnim: string; glowAnim: string }
> = {
  1: {
    thumb: "bg-[#eef6ef]",
    text: "text-[#3d6b4a]",
    idle: "text-neutral-500 hover:text-[#4f7a5b]",
    ring: "#d9e8dc",
    glow: "rgba(96,150,113,0.45)",
    ease: "cubic-bezier(0.32,0.72,0,1)",
    duration: 240,
    textAnim: "motion-safe:animate-[quiz-dq-text-soft_280ms_cubic-bezier(0.22,1,0.36,1)_both]",
    glowAnim: "motion-safe:animate-[quiz-dq-glow-soft_340ms_ease-out_both]",
  },
  2: {
    thumb: "bg-[#faf3e4]",
    text: "text-[#8a6530]",
    idle: "text-neutral-500 hover:text-[#8a6530]",
    ring: "#eddfc5",
    glow: "rgba(176,136,80,0.5)",
    ease: "cubic-bezier(0.34,1.4,0.64,1)",
    duration: 300,
    textAnim: "motion-safe:animate-[quiz-dq-text-lift_300ms_cubic-bezier(0.34,1.4,0.64,1)_both]",
    glowAnim: "motion-safe:animate-[quiz-dq-glow-ring_380ms_cubic-bezier(0.22,1,0.36,1)_both]",
  },
  3: {
    thumb: "bg-[#fcefeb]",
    text: "text-[#a33f2d]",
    idle: "text-neutral-500 hover:text-[#a33f2d]",
    ring: "#f3d5cc",
    glow: "rgba(190,76,54,0.55)",
    ease: "cubic-bezier(0.28,1.6,0.5,1)",
    duration: 340,
    textAnim: "motion-safe:animate-[quiz-dq-text-pop_440ms_cubic-bezier(0.34,1.56,0.64,1)_both]",
    glowAnim: "motion-safe:animate-[quiz-dq-glow-burst_440ms_cubic-bezier(0.22,1,0.36,1)_both]",
  },
};

const DIFFICULTY_LEVELS = [1, 2, 3] as const;

/** 出题难度的三档选择：滑块位置共享，色调、弹性与落点光晕随档位变化。 */
export function DifficultySegment({ value, onChange }: { value: 1 | 2 | 3; onChange: (value: 1 | 2 | 3) => void }) {
  const itemRefs = useRef<Partial<Record<1 | 2 | 3, HTMLButtonElement | null>>>({});
  const [thumb, setThumb] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    const measure = () => {
      const el = itemRefs.current[value];
      if (!el) return;
      setThumb({ left: el.offsetLeft, top: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight });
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
  }, [value, ready]);

  /** 与 Segmented 同一套键盘口径：选中项是唯一 Tab 停靠点，方向键移焦点。 */
  const moveFocus = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = DIFFICULTY_LEVELS.length - 1;
    let target = -1;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") target = index === last ? 0 : index + 1;
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") target = index === 0 ? last : index - 1;
    else if (event.key === "Home") target = 0;
    else if (event.key === "End") target = last;
    if (target >= 0) {
      event.preventDefault();
      const key = DIFFICULTY_LEVELS[target];
      itemRefs.current[key]?.focus();
    }
  };

  const tone = DIFFICULTY_TONE[value];

  return (
    <div role="group" aria-label="难度" className="relative inline-flex items-start gap-0.5 rounded-[10px] bg-neutral-100 p-1">
      {thumb && (
        <span
          aria-hidden
          className={cn("pointer-events-none absolute left-0 top-0 rounded-md", tone.thumb)}
          style={{
            transform: `translate(${thumb.left}px, ${thumb.top}px)`,
            width: thumb.width,
            height: thumb.height,
            boxShadow: `inset 0 0 0 1px ${tone.ring}, 0 1px 0 rgb(0 0 0 / 0.10)`,
            transition: ready
              ? `transform ${tone.duration}ms ${tone.ease}, width 240ms ease, height 240ms ease, background-color 200ms ease`
              : "none",
          }}
        >
          <span
            key={value}
            aria-hidden
            className={cn("absolute inset-0 rounded-md opacity-0", tone.glowAnim)}
            style={{ boxShadow: `0 0 10px 2px ${tone.glow}` }}
          />
        </span>
      )}
      {DIFFICULTY_LEVELS.map((level, index) => {
        const on = level === value;
        const t = DIFFICULTY_TONE[level];
        return (
          <button
            key={level}
            ref={(el) => {
              itemRefs.current[level] = el;
            }}
            type="button"
            aria-pressed={on}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(level)}
            onKeyDown={(event) => moveFocus(event, index)}
            className={cn(
              "relative z-10 inline-flex h-6 items-center justify-center whitespace-nowrap rounded-md px-2.5 text-[11px] transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900/25",
              on ? cn("font-medium", t.text, level === 3 && "font-semibold") : t.idle,
            )}
          >
            <span className={cn("inline-block", on && t.textAnim)}>{DIFFICULTY_LABEL[level]}</span>
          </button>
        );
      })}
    </div>
  );
}
