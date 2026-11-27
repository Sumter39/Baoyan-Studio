"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import {
  DonutRing,
  useCountUp,
  useReducedMotion,
  type RingDatum,
} from "@/components/ui/donut-ring";

/* 环形分段与入场编排在公共件 components/ui/donut-ring（beUI donut-chart 口径）；
   这里只保留题集自己的中心排版与图例样式。 */

export type DonutDatum = RingDatum;

/** 6 位色转带透明度的 rgba，用于选中态图例的浅底与描边。 */
function rgbaOf(hex: string, alpha: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/** 把状态色压暗，用作浅底上的文字色，保证对比度。 */
function shadeOf(hex: string, ratio: number) {
  const n = parseInt(hex.slice(1), 16);
  const dark = (c: number) => Math.round(c * (1 - ratio));
  return `rgb(${dark(n >> 16)}, ${dark((n >> 8) & 255)}, ${dark(n & 255)})`;
}

export function CountNumber({ value, className }: { value: number; className?: string }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  const display = useCountUp(mounted ? value : 0);
  return <span className={cn("tabular-nums", className)}>{display}</span>;
}

export function Donut({
  items,
  size = 140,
  thickness = 14,
  radius = 78,
  gapDeg = 6,
  active = null,
  onActive,
  onSelect,
  caption = "题",
  surface = "light",
  className,
}: {
  items: DonutDatum[];
  size?: number;
  thickness?: number;
  radius?: number;
  gapDeg?: number;
  active?: string | null;
  onActive?: (key: string | null) => void;
  onSelect?: (key: string) => void;
  caption?: string;
  surface?: "light" | "sand";
  className?: string;
}) {
  const focused = items.find((item) => item.key === active) ?? null;
  const total = items.reduce(
    (sum, item) => sum + (Number.isFinite(item.value) && item.value > 0 ? item.value : 0),
    0,
  );
  const focusedShare = focused && total ? focused.value / total : 0;
  const captionText = focused ? `${focused.label} · ${Math.round(focusedShare * 100)}%` : caption;

  return (
    <DonutRing
      items={items}
      size={size}
      thickness={thickness}
      radius={radius}
      gapDeg={gapDeg}
      active={active}
      onActive={onActive}
      onSelect={onSelect}
      value={focused ? focused.value : total}
      caption={captionText}
      numberClassName="quiz-serif font-semibold leading-none tracking-[-0.01em] text-neutral-900"
      numberStyle={{ fontSize: Math.round(size * 0.2) }}
      captionClassName={cn("text-[9.5px]", surface === "sand" ? "text-[#9a8a72]" : "text-neutral-400")}
      trackClassName={surface === "sand" ? "stroke-[#e9e1d2]" : "stroke-neutral-100"}
      label={caption}
      className={className}
    />
  );
}

export function DonutLegend({
  items,
  active,
  selected = null,
  onActive,
  onSelect,
  surface = "light",
  className,
}: {
  items: DonutDatum[];
  active: string | null;
  selected?: string | null;
  onActive: (key: string | null) => void;
  onSelect?: (key: string) => void;
  surface?: "light" | "sand";
  className?: string;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-0.5", className)}>
      {items.map((item) => {
        const on = active === item.key;
        const locked = selected === item.key;
        return (
          <button
            key={item.key}
            type="button"
            aria-pressed={locked}
            onClick={onSelect ? () => onSelect(item.key) : undefined}
            onPointerEnter={() => onActive(item.key)}
            onPointerLeave={() => onActive(null)}
            onFocus={() => onActive(item.key)}
            onBlur={() => onActive(null)}
            className={cn(
              "flex h-6 items-center gap-2 rounded-md px-1.5 text-left transition-[background-color,box-shadow,color] duration-150",
              !locked && on && (surface === "sand" ? "bg-white/60" : "bg-neutral-50"),
            )}
            style={
              locked
                ? {
                    backgroundColor: "#ffffff",
                    boxShadow: `inset 0 0 0 1px ${rgbaOf(item.color, 0.55)}`,
                  }
                : undefined
            }
          >
            <i className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: item.color }} />
            <span
              className={cn(
                "truncate text-[11px]",
                !locked && (surface === "sand" ? "text-[#7a6a53]" : "text-neutral-500"),
              )}
              style={locked ? { color: shadeOf(item.color, 0.34) } : undefined}
            >
              {item.label}
            </span>
            <span
              className="quiz-serif ml-auto tabular-nums text-[11px] text-neutral-900"
              style={locked ? { color: shadeOf(item.color, 0.26) } : undefined}
            >
              {item.value}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function MiniRing({
  pct,
  size = 20,
  color = "#b08850",
}: {
  pct: number;
  size?: number;
  color?: string;
}) {
  const reduce = useReducedMotion();
  const [on, setOn] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setOn(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  const r = 7;
  const circumference = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 18 18" width={size} height={size} className="-rotate-90 shrink-0" aria-hidden="true">
      <circle cx="9" cy="9" r={r} fill="none" strokeWidth="2.5" className="stroke-neutral-200" />
      <circle
        cx="9"
        cy="9"
        r={r}
        fill="none"
        strokeWidth="2.5"
        strokeLinecap="round"
        stroke={color}
        style={{
          strokeDasharray: circumference,
          strokeDashoffset: on ? circumference * (1 - Math.max(0, Math.min(1, pct))) : circumference,
          transition: reduce ? "none" : "stroke-dashoffset 620ms cubic-bezier(0.16,1,0.3,1)",
        }}
      />
    </svg>
  );
}