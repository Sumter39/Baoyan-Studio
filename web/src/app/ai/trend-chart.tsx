"use client";

import { useRef, useState } from "react";

/** 画布常量（与 stats/page.tsx 空态 SVG 保持一致） */
export const TREND_W = 720;
export const TREND_H = 250;
export const TREND_PAD = { l: 10, r: 10, t: 16, b: 26 } as const;

/** 服务端序列化好的系列数据 */
export type TrendSeriesData = {
  key: string;
  label: string;
  color: string;
  vals: number[];
};

/** 单调三次插值（d3 curveMonotoneX 同款）：平滑且不过冲，不会在无数据处鼓出假包 */
function smoothPath(pts: [number, number][]) {
  const n = pts.length;
  if (n < 2) return "";
  const dx: number[] = [];
  const m: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx.push(pts[i + 1][0] - pts[i][0]);
    m.push((pts[i + 1][1] - pts[i][1]) / (dx[i] || 1));
  }
  /** 切线斜率（Fritsch–Carlson），相邻段异号时取 0（该点成为拐点） */
  const t: number[] = [m[0]];
  for (let i = 1; i < n - 1; i++) {
    if (m[i - 1] * m[i] <= 0) t.push(0);
    else {
      const w1 = 2 * dx[i] + dx[i - 1];
      const w2 = dx[i] + 2 * dx[i - 1];
      t.push((w1 + w2) / (w1 / m[i - 1] + w2 / m[i]));
    }
  }
  t.push(m[n - 2]);
  let d = `M${pts[0][0].toFixed(2)},${pts[0][1].toFixed(2)}`;
  for (let i = 0; i < n - 1; i++) {
    const c1x = pts[i][0] + dx[i] / 3;
    const c1y = pts[i][1] + (t[i] * dx[i]) / 3;
    const c2x = pts[i + 1][0] - dx[i] / 3;
    const c2y = pts[i + 1][1] - (t[i + 1] * dx[i]) / 3;
    d += ` C${c1x.toFixed(2)},${c1y.toFixed(2)} ${c2x.toFixed(2)},${c2y.toFixed(2)} ${pts[i + 1][0].toFixed(2)},${pts[i + 1][1].toFixed(2)}`;
  }
  return d;
}

const fmtVal = (n: number) => n.toLocaleString("zh-CN", { maximumFractionDigits: 1 });

/**
 * 趋势折线图（同济 UsageTrend 对齐）：
 * - 逐点 circle 符号 + x 轴线 + 网格线
 * - 面积仅总量模式、平铺 opacity 0.08
 * - 悬停 = axis 触发：竖向指针线 + 跟随气泡列出全系列值（平滑跟随，echarts 同款）
 * - emphasis focus:"series"：悬停某条线时其余系列变淡
 */
export default function TrendChart({
  labels,
  series,
  max,
  split,
  unit,
}: {
  labels: string[];
  series: TrendSeriesData[];
  max: number;
  split: boolean;
  unit: string;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const lastIdx = useRef<number | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [hoverKey, setHoverKey] = useState<string | null>(null);

  const bucketLen = labels.length;
  const baseY = TREND_H - TREND_PAD.b;
  const xAt = (i: number) =>
    TREND_PAD.l + (i * (TREND_W - TREND_PAD.l - TREND_PAD.r)) / Math.max(1, bucketLen - 1);
  const yAt = (v: number) =>
    TREND_PAD.t + (1 - v / max) * (TREND_H - TREND_PAD.t - TREND_PAD.b);

  const place = (x: number, y: number, first: boolean) => {
    const tipEl = tipRef.current;
    const wrap = wrapRef.current;
    if (!tipEl || !wrap) return;
    const w = tipEl.offsetWidth;
    const h = tipEl.offsetHeight;
    const maxX = wrap.clientWidth - w - 2;
    const maxY = wrap.clientHeight - h - 2;
    let px = x + 14;
    let py = y + 18;
    if (px > maxX) px = x - w - 14;
    if (py > maxY) py = y - h - 16;
    px = Math.max(2, px);
    py = Math.max(2, py);
    if (first) {
      // 首次出现：先无过渡定位到光标处，再恢复过渡，避免从 (0,0) 滑过来
      tipEl.style.transitionProperty = "opacity";
      tipEl.style.transform = `translate(${px}px, ${py}px)`;
      void tipEl.offsetWidth;
      tipEl.style.transitionProperty = "";
    } else {
      tipEl.style.transform = `translate(${px}px, ${py}px)`;
    }
  };

  const hide = () => {
    const tipEl = tipRef.current;
    if (tipEl) tipEl.style.opacity = "0";
    lastIdx.current = null;
    setHoverIdx(null);
  };

  const onMove = (e: React.MouseEvent) => {
    const wrap = wrapRef.current;
    const tipEl = tipRef.current;
    if (!wrap || !tipEl || bucketLen === 0) return;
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
    place(x, y, first);
    tipEl.style.opacity = "1";
  };

  const geo = series.map((s) => {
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
      ? [...series].sort((a, b) => (b.vals[hoverIdx] ?? 0) - (a.vals[hoverIdx] ?? 0))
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
        </defs>
        {/* 网格线 + x 轴线 */}
        {[1, 2, 3].map((i) => (
          <line
            key={i}
            x1={TREND_PAD.l}
            x2={TREND_W - TREND_PAD.r}
            y1={TREND_PAD.t + (i * (TREND_H - TREND_PAD.t - TREND_PAD.b)) / 3}
            y2={TREND_PAD.t + (i * (TREND_H - TREND_PAD.t - TREND_PAD.b)) / 3}
            stroke="#e5e5e5"
            strokeWidth="1"
          />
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
                opacity: hoverKey && hoverKey !== s.key ? 0.22 : 1,
                transition: "opacity 0.2s ease",
              }}
            >
              {s.area ? (
                <path d={s.area} fill={s.color} fillOpacity={0.08} className="chart-area" />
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
