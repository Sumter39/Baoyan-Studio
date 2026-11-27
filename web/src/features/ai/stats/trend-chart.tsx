"use client";

import { useId, useRef, useState } from "react";
import { TREND_H, TREND_PAD, TREND_W } from "@/features/ai/stats/trend-canvas";
import { useFollowTip } from "@/features/ai/use-follow-tip";
import { smoothPath } from "./curve";

/** 服务端序列化好的系列数据 */
type TrendSeriesData = {
  key: string;
  label: string;
  color: string;
  vals: number[];
};

const fmtVal = (n: number) => n.toLocaleString("zh-CN", { maximumFractionDigits: 1 });

/** 把上限抬到 1 / 2 / 5 × 10ⁿ 的整刻度：轴读数取「0 / 50万 / 100万 / 150万」，不按最大值三等分 */
function niceDomain(values: number[], count: number) {
  const max = Math.max(0, ...values);
  if (max <= 0) return { max: 1, ticks: [0, 1] };
  const raw = max / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const fraction = raw / power;
  const step = (fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10) * power;
  const top = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= top + step / 1e6; v += step) ticks.push(Number(v.toPrecision(12)));
  return { max: top, ticks };
}

/**
 * 趋势折线图（同济 UsageTrend 对齐）：
 * - y 轴 1/2/5 整刻度 + x 轴线、x 标签；按当前可见系列重新定域
 * - 面积仅总量模式（渐变到透明）
 * - 悬停 = axis 触发：竖向指针线 + 跟随气泡列出可见系列值（平滑跟随，echarts 同款）
 * - emphasis focus:"series"：悬停某条线时其余系列变淡
 * - onHoverIndex 把当前桶回传给卡片头部；图例点选显隐由 trend-block 管
 */
export default function TrendChart({
  labels,
  visible,
  split,
  unit,
  onHoverIndex,
}: {
  labels: string[];
  visible: TrendSeriesData[];
  split: boolean;
  unit: string;
  onHoverIndex?: (index: number | null) => void;
}) {
  const { wrapRef, tipRef, show, hide: hideTip } = useFollowTip();
  const lastIdx = useRef<number | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [hoverKey, setHoverKey] = useState<string | null>(null);
  const gradientId = useId().replace(/:/g, "x");

  const bucketLen = labels.length;
  const baseY = TREND_H - TREND_PAD.b;
  const xAt = (i: number) =>
    TREND_PAD.l + (i * (TREND_W - TREND_PAD.l - TREND_PAD.r)) / Math.max(1, bucketLen - 1);
  const domain = niceDomain(
    visible.flatMap((s) => s.vals),
    4,
  );
  const yAt = (v: number) =>
    TREND_PAD.t +
    (1 - Math.min(v, domain.max) / domain.max) * (TREND_H - TREND_PAD.t - TREND_PAD.b);

  /** y 轴刻度文案：秒保留 1 位小数；大数走中文万/亿；其余取整 */
  const fmtAxis = (v: number) => {
    if (v === 0) return "0";
    if (unit === "秒") return v >= 10 ? String(Math.round(v)) : v.toFixed(1);
    if (v >= 1e8) {
      const y = v / 1e8;
      return `${y >= 10 ? Math.round(y) : y.toFixed(1).replace(/\.0$/, "")}亿`;
    }
    if (v >= 1e4) {
      const w = v / 1e4;
      return `${w >= 100 ? Math.round(w) : w.toFixed(1).replace(/\.0$/, "")}万`;
    }
    return String(Math.round(v));
  };
  const activeKey = visible.some((s) => s.key === hoverKey) ? hoverKey : null;

  const hide = () => {
    hideTip();
    lastIdx.current = null;
    setHoverIdx(null);
    onHoverIndex?.(null);
  };

  const onMove = (e: React.MouseEvent) => {
    const wrap = wrapRef.current;
    if (!wrap || bucketLen === 0 || visible.length === 0) return;
    const rect = wrap.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const vx = (x / rect.width) * TREND_W;
    const step = (TREND_W - TREND_PAD.l - TREND_PAD.r) / Math.max(1, bucketLen - 1);
    if (vx < TREND_PAD.l - step / 2 || vx > TREND_W - TREND_PAD.r + step / 2) {
      hide();
      return;
    }
    const idx = Math.max(0, Math.min(bucketLen - 1, Math.round((vx - TREND_PAD.l) / step)));
    const first = lastIdx.current !== idx;
    lastIdx.current = idx;
    setHoverIdx(idx);
    onHoverIndex?.(idx);
    show(x, y, first);
  };

  const geo = visible.map((s) => {
    const pts = s.vals.map((v, i) => [xAt(i), yAt(v)] as [number, number]);
    const line = smoothPath(pts);
    const last = pts[pts.length - 1];
    const area =
      !split && pts.length > 1
        ? `${line} L${last[0].toFixed(2)},${baseY} L${pts[0][0].toFixed(2)},${baseY} Z`
        : "";
    return { ...s, pts, line, area };
  });

  const tipRows =
    hoverIdx !== null
      ? [...visible].sort((a, b) => (b.vals[hoverIdx] ?? 0) - (a.vals[hoverIdx] ?? 0))
      : [];

  return (
    <div ref={wrapRef} className="relative" onMouseMove={onMove} onMouseLeave={hide}>
      <svg viewBox={`0 0 ${TREND_W} ${TREND_H}`} className="block w-full cursor-default">
        <defs>
          <clipPath id="trend-clip">
            <rect
              x={TREND_PAD.l - 4}
              y={0}
              width={TREND_W - TREND_PAD.l - TREND_PAD.r + 8}
              height={baseY + 2}
            />
          </clipPath>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={visible[0]?.color ?? "#171717"} stopOpacity={0.2} />
            <stop offset="100%" stopColor={visible[0]?.color ?? "#171717"} stopOpacity={0} />
          </linearGradient>
        </defs>
        {/* y 轴整刻度与网格线 */}
        {domain.ticks.map((v, i) =>
          i === 0 ? null : (
            <line
              key={i}
              x1={TREND_PAD.l}
              x2={TREND_W - TREND_PAD.r}
              y1={yAt(v)}
              y2={yAt(v)}
              stroke="#e5e5e5"
              strokeWidth="1"
            />
          ),
        )}
        {domain.ticks.map((v, i) => (
          <text
            key={`t${i}`}
            x={TREND_PAD.l - 6}
            y={yAt(v) + 3.5}
            textAnchor="end"
            fontSize="10.5"
            fill="#a3a3a3"
          >
            {fmtAxis(v)}
          </text>
        ))}
        <line
          x1={TREND_PAD.l}
          x2={TREND_W - TREND_PAD.r}
          y1={baseY}
          y2={baseY}
          stroke="#e5e5e5"
          strokeWidth="1"
        />
        {/* x 刻度标签（MM-DD） */}
        {[0, 1, 2, 3, 4].map((k) => {
          const i = Math.round((k * (bucketLen - 1)) / 4);
          return (
            <text
              key={k}
              x={xAt(i)}
              y={TREND_H - 6}
              textAnchor={k === 0 ? "start" : k === 4 ? "end" : "middle"}
              fontSize="11"
              fill="#a3a3a3"
            >
              {labels[i]}
            </text>
          );
        })}
        <g clipPath="url(#trend-clip)">
          {geo.map((s) => (
            <g
              key={s.key}
              style={{
                opacity: activeKey && activeKey !== s.key ? 0.22 : 1,
                transition: "opacity 0.2s ease",
              }}
            >
              {s.area ? (
                <path d={s.area} fill={`url(#${gradientId})`} className="chart-area" />
              ) : null}
              {s.pts.length > 1 ? (
                <path
                  d={s.line}
                  fill="none"
                  stroke={s.color}
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  pathLength={1}
                  className="chart-line"
                />
              ) : (
                <circle cx={s.pts[0][0]} cy={s.pts[0][1]} r="3.5" fill={s.color} />
              )}
              {/* 逐点符号（echarts symbol circle size 4） */}
              {s.pts.map((p, i) => (
                <circle key={i} cx={p[0].toFixed(2)} cy={p[1].toFixed(2)} r="2" fill={s.color} />
              ))}
              {/* 悬停列的强调点 */}
              {hoverIdx !== null && s.pts[hoverIdx] ? (
                <circle
                  cx={s.pts[hoverIdx][0].toFixed(2)}
                  cy={s.pts[hoverIdx][1].toFixed(2)}
                  r="3.5"
                  fill={s.color}
                  stroke="#fff"
                  strokeWidth="2"
                  pointerEvents="none"
                />
              ) : null}
              {/* emphasis 捕获层：悬停某条线 → 其余系列变淡 */}
              {s.pts.length > 1 ? (
                <path
                  d={s.line}
                  fill="none"
                  stroke="transparent"
                  strokeWidth="14"
                  style={{ pointerEvents: "stroke" }}
                  onPointerEnter={() => setHoverKey(s.key)}
                  onPointerLeave={() => setHoverKey(null)}
                />
              ) : null}
            </g>
          ))}
        </g>
        {/* 图例把所有系列都点掉时留一句恢复提示 */}
        {visible.length === 0 ? (
          <text
            x={(TREND_PAD.l + TREND_W - TREND_PAD.r) / 2}
            y={(TREND_PAD.t + baseY) / 2}
            textAnchor="middle"
            fontSize="13"
            fill="#a3a3a3"
          >
            系列已全部隐藏
          </text>
        ) : null}
        {/* 竖向 axis 指针 */}
        {hoverIdx !== null ? (
          <line
            x1={xAt(hoverIdx).toFixed(2)}
            x2={xAt(hoverIdx).toFixed(2)}
            y1={TREND_PAD.t}
            y2={baseY}
            stroke="#c9c9ce"
            strokeWidth="1"
            pointerEvents="none"
          />
        ) : null}
      </svg>

      {/* 跟随 tooltip：axis 触发，列出全系列值 */}
      <div
        ref={tipRef}
        className="heat-tip pointer-events-none absolute left-0 top-0 z-50 whitespace-nowrap rounded-lg bg-white px-3.5 py-2.5 text-[14px] text-neutral-800 opacity-0 shadow-[0_6px_16px_rgba(0,0,0,0.08),0_3px_6px_-4px_rgba(0,0,0,0.12),0_9px_28px_8px_rgba(0,0,0,0.05)]"
      >
        {hoverIdx !== null ? (
          <div className="flex min-w-[150px] flex-col gap-1.5">
            <div className="text-[12px] leading-none text-neutral-400">{labels[hoverIdx]}</div>
            {tipRows.map((s) => (
              <div key={s.key} className="flex items-center gap-2 leading-none">
                <span className="size-2 rounded-full" style={{ backgroundColor: s.color }} />
                <span className="text-neutral-600">{s.label}</span>
                <span className="ml-auto pl-4 font-bold tabular-nums">
                  {fmtVal(s.vals[hoverIdx] ?? 0)}
                </span>
                <span className="text-[11px] text-neutral-400">{unit}</span>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
