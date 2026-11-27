"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { cn } from "@/lib/utils";

/* 环形图公共件（课程练习题 / AI 统计共用，几何与动效照 beUI donut-chart）：
   从 12 点顺时针排段、段间留缝；整环扫入 + 段依次淡入；
   悬停段加粗、其余段压暗（只加粗不离环，避免看起来画歪）；中心数字滚动到当前值。 */

export type RingDatum = { key: string; label: string; value: number; color: string };

const BOX = 200;
const MID = BOX / 2;

const polar = (radius: number, deg: number) => {
  const rad = (deg * Math.PI) / 180;
  return [MID + radius * Math.sin(rad), MID - radius * Math.cos(rad)] as const;
};

function buildRing(
  items: RingDatum[],
  radius: number,
  thickness: number,
  gapDeg: number,
  cap: "round" | "butt",
) {
  const valid = items.filter((item) => Number.isFinite(item.value) && item.value > 0);
  const total = valid.reduce((sum, item) => sum + item.value, 0);
  // 圆头每端会多占半个线宽的角度，留缝时一并扣掉，段与段才不会粘在一起
  const capDeg = cap === "round" ? (thickness / 2 / radius) * (180 / Math.PI) : 0;
  const single = valid.length === 1;
  let cursor = 0;
  const placed = valid.map((item) => {
    const share = total ? item.value / total : 0;
    const sweep = share * 360;
    const inset = single ? 0 : gapDeg / 2 + capDeg;
    let start = cursor + inset;
    let end = Math.max(start + 0.01, cursor + sweep - inset);
    let lineCap = cap;
    // 扣掉两端圆头后没有弧长了：再画就是个比占比更宽的圆点，会压到邻段；改平头保住真实宽度
    if (!single && cap === "round" && sweep - 2 * inset <= 0.01) {
      start = cursor + gapDeg / 2;
      end = Math.max(start + 0.01, cursor + sweep - gapDeg / 2);
      lineCap = "butt";
    }
    cursor += sweep;
    let path: string;
    if (single) {
      const [x1, y1] = polar(radius, 0);
      const [x2, y2] = polar(radius, 180);
      path = `M ${x1} ${y1} A ${radius} ${radius} 0 1 1 ${x2} ${y2} A ${radius} ${radius} 0 1 1 ${x1} ${y1}`;
    } else {
      const [x1, y1] = polar(radius, start);
      const [x2, y2] = polar(radius, end);
      path = `M ${x1} ${y1} A ${radius} ${radius} 0 ${end - start > 180 ? 1 : 0} 1 ${x2} ${y2}`;
    }
    return { ...item, share, path, lineCap };
  });
  return { placed, total };
}

const REDUCE_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function subscribeReducedMotion(onChange: () => void) {
  const mq = window.matchMedia(REDUCE_MOTION_QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

function getReducedMotionSnapshot() {
  return window.matchMedia(REDUCE_MOTION_QUERY).matches;
}

export function useReducedMotion() {
  return useSyncExternalStore(subscribeReducedMotion, getReducedMotionSnapshot, () => false);
}

/** 数字滚动：值变化时从当前显示值缓动到新值（悬停切段时中心读数跟着滚） */
export function useCountUp(value: number, duration = 320) {
  const reduce = useReducedMotion();
  const [display, setDisplay] = useState(value);
  const current = useRef(value);

  useEffect(() => {
    current.current = display;
  }, [display]);

  useEffect(() => {
    if (reduce) {
      current.current = value;
      // 减弱动效时立即展示目标值；rAF 把动画显示状态合并到下一帧追平。
      const raf = requestAnimationFrame(() => setDisplay(value));
      return () => cancelAnimationFrame(raf);
    }
    const from = current.current;
    if (from === value) {
      const raf = requestAnimationFrame(() => setDisplay(value));
      return () => cancelAnimationFrame(raf);
    }
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplay(Math.round(from + (value - from) * eased));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration, reduce]);

  return reduce ? value : display;
}

export function DonutRing({
  items,
  size = 140,
  thickness = 14,
  radius = 78,
  gapDeg = 6,
  cap = "round",
  inactiveOpacity = 0.5,
  active = null,
  onActive,
  onSelect,
  value,
  format,
  caption,
  numberClassName,
  numberStyle,
  captionClassName,
  trackClassName = "stroke-neutral-100",
  label,
  className,
}: {
  items: RingDatum[];
  size?: number;
  thickness?: number;
  radius?: number;
  gapDeg?: number;
  cap?: "round" | "butt";
  /** 悬停某项时其余段的压暗强度（默认 0.5） */
  inactiveOpacity?: number;
  active?: string | null;
  onActive?: (key: string | null) => void;
  onSelect?: (key: string) => void;
  /** 中心数字的目标值（切换时滚动过去） */
  value: number;
  format?: (n: number) => string;
  /** 中心数字下方的一行说明（不传则只留数字） */
  caption?: string;
  numberClassName?: string;
  numberStyle?: React.CSSProperties;
  captionClassName?: string;
  trackClassName?: string;
  label?: string;
  className?: string;
}) {
  const { placed } = buildRing(items, radius, thickness, gapDeg, cap);
  const display = useCountUp(value);
  const ringOrigin = { transformBox: "view-box", transformOrigin: `${MID}px ${MID}` } as const;

  return (
    <div className={cn("relative shrink-0", className)} style={{ width: size, height: size }}>
      <svg
        viewBox={`0 0 ${BOX} ${BOX}`}
        role="img"
        aria-label={label ?? caption ?? "环形图"}
        className="h-full w-full overflow-visible"
      >
        <circle cx={MID} cy={MID} r={radius} fill="none" strokeWidth={thickness} className={trackClassName} />
        <g
          className="motion-safe:animate-[donut-ring-in_900ms_cubic-bezier(0.16,1,0.3,1)_both]"
          style={ringOrigin}
        >
          {placed.map((segment, i) => {
            const on = active === segment.key;
            return (
              <g
                key={segment.key}
                className="motion-safe:animate-[donut-seg-in_400ms_ease-out_both]"
                style={{ animationDelay: `${140 + i * 60}ms` }}
              >
                <path
                  d={segment.path}
                  fill="none"
                  stroke={segment.color}
                  strokeWidth={on ? thickness + 2 : thickness}
                  strokeLinecap={segment.lineCap}
                  style={{
                    // 只加粗不离环：绕圆心缩放会把弧推离轨道，看起来像画歪了
                    opacity: active && !on ? inactiveOpacity : 1,
                    transition:
                      "stroke-width 240ms cubic-bezier(0.22,1,0.36,1), opacity 240ms ease",
                  }}
                />
              </g>
            );
          })}
        </g>
        {onActive || onSelect ? (
          <g>
            {placed.map((segment) => (
              <path
                key={segment.key}
                d={segment.path}
                fill="none"
                stroke="transparent"
                strokeWidth={thickness + 12}
                strokeLinecap={cap}
                pointerEvents="stroke"
                className="cursor-pointer"
                onPointerEnter={onActive ? () => onActive(segment.key) : undefined}
                onPointerLeave={onActive ? () => onActive(null) : undefined}
                onClick={onSelect ? () => onSelect(segment.key) : undefined}
              />
            ))}
          </g>
        ) : null}
      </svg>

      <div
        className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center"
        data-donut-center
      >
        <span className={cn("tabular-nums", numberClassName)} style={numberStyle}>
          {format ? format(display) : display}
        </span>
        {caption ? (
          <div className="relative mt-1.5 h-3.5 w-[108px] overflow-hidden">
            <span
              key={caption}
              className={cn(
                "absolute inset-0 truncate leading-3.5 motion-safe:animate-[donut-line-in_220ms_cubic-bezier(0.22,1,0.36,1)]",
                captionClassName,
              )}
            >
              {caption}
            </span>
          </div>
        ) : null}
      </div>
    </div>
  );
}