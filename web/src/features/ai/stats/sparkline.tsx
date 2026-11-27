import { smoothPath } from "./curve";

/**
 * 指标卡迷你走势：纯 SVG、无交互、不占 Tab 位。
 * 无数据的天视为「没有采样」而不画断口：有值的点按日序连成一条线（空档多时不会碎成一截一截）。
 * preserveAspectRatio=none 让线铺满卡片宽度，vector-effect 保住描边粗细。
 */
export function Sparkline({
  values,
  area = false,
  className,
}: {
  values: (number | null)[];
  area?: boolean;
  className?: string;
}) {
  const present = values.filter((v): v is number => v !== null && Number.isFinite(v));
  if (present.length < 2) return null;

  const W = 100;
  const H = 32;
  const PAD = 2;
  const lo = Math.min(...present);
  const hi = Math.max(...present);
  const span = hi - lo || 1;
  const n = values.length;
  const x = (i: number) => PAD + (n === 1 ? (W - PAD * 2) / 2 : (i / (n - 1)) * (W - PAD * 2));
  const y = (v: number) => (hi === lo ? H / 2 : PAD + ((hi - v) / span) * (H - PAD * 2));

  const pts: [number, number][] = [];
  values.forEach((v, i) => {
    if (v === null || !Number.isFinite(v)) return;
    pts.push([x(i), y(v)]);
  });
  if (pts.length < 2) return null;

  const line = smoothPath(pts);
  // 全平（全 0）时面积会摊成一条灰带；只留线，别像进度条
  const areaPath =
    area && hi !== lo
      ? `${line} L${pts[pts.length - 1][0].toFixed(2)},${H} L${pts[0][0].toFixed(2)},${H} Z`
      : null;

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      aria-hidden="true"
      className={className}
    >
      {areaPath ? <path d={areaPath} fill="currentColor" fillOpacity={0.1} /> : null}
      <path
        d={line}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.4}
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}