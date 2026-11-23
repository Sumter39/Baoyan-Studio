"use client";

import { useRef, useState } from "react";
import type { TargetRow } from "@/features/targets/rows";
import { CHANNELS, hasInterviewed } from "@/lib/targets";
import { cn } from "@/lib/utils";
import { StatsReveal } from "@/features/targets/overview/reveal";

/**
 * 院校总览的统计区：申请漏斗、批次分布、学位构成。
 * 三个面板统一按报考专业统计，批次面板也一样（一所学校在多个批次投递会分开计）。
 *
 * 悬停聚焦：指到某一图元，所在面板内的其他图元退灰，其他面板不动；
 * 柱条分段和圆环弧段会弹出一枚只含百分比的浮卡（图上已有的信息不重复弹）。
 */

type ResultKey = "offer" | "wait" | "fail" | "out" | "live";

/** 结果档的固定顺序：好结果在前，收尾形态在后，未出结果的垫底 */
const RESULTS: Record<ResultKey, { label: string; color: string }> = {
  offer: { label: "优营", color: "#10b981" },
  wait: { label: "候补", color: "#f59e0b" },
  fail: { label: "不通过", color: "#f87171" },
  // 冷灰蓝：纯灰和悬停退灰后的图元分不清，这里必须带一点色相
  out: { label: "未进复试", color: "#94a3b8" },
  live: { label: "进行中", color: "#3b82f6" },
};

const RESULT_ORDER: ResultKey[] = ["offer", "wait", "fail", "out", "live"];

/** 专业进度 → 统计用的结果档 */
function resultOf(status: string): ResultKey {
  if (status === "优营") return "offer";
  if (status === "候补") return "wait";
  if (status === "未进复试") return "out";
  if (status === "不通过" || status === "未通过") return "fail";
  return "live";
}

const DEGREE_TONE: Record<string, string> = {
  学硕: "#2563eb",
  专硕: "#f59e0b",
  直博: "#7c3aed",
  工程硕博: "#0d9488",
};

/** 工程硕士 / 工程博士合成一类，环上太少的两段并着看 */
const degreeOf = (raw: string) => (raw.startsWith("工程") ? "工程硕博" : raw);

// 漏斗画布：左侧标签列、中部收窄段、右侧数字列
const FUNNEL_W = 150;
const FUNNEL_H = 34;
const FUNNEL_GAP = 6;
const FUNNEL_CX = 112;
const FUNNEL_VB_W = 280;

/** BoardUI 式收窄段：侧缘平直段占带高 42%，S 弯控制点在 71%，底边落到下一层宽度 */
function funnelBandPath(xC: number, wTop: number, wBot: number, y0: number, h: number) {
  const f = (v: number) => v.toFixed(2);
  const lT = xC - wTop / 2, rT = xC + wTop / 2;
  const lB = xC - wBot / 2, rB = xC + wBot / 2;
  const yA = y0 + h * 0.42, yC = y0 + h * 0.71, y1 = y0 + h;
  return `M${f(lT)},${f(y0)} L${f(rT)},${f(y0)} L${f(rT)},${f(yA)} C${f(rT)},${f(yC)} ${f(rB)},${f(yC)} ${f(rB)},${f(y1)} L${f(lB)},${f(y1)} C${f(lB)},${f(yC)} ${f(lT)},${f(yC)} ${f(lT)},${f(yA)} Z`;
}

/** 软边三层：同一收窄段横向外扩再叠两层低透明度，光晕只出现在收窄方向的侧缘 */
const FUNNEL_HALO = [
  { infl: 12, opacity: 0.1 },
  { infl: 6, opacity: 0.22 },
  { infl: 0, opacity: 1 },
];

type HoverPanel = "funnel" | "batch" | "degree";

type HoverInfo = {
  panel: HoverPanel;
  /** 悬停元素自己的 id，同面板内其余图元据此退灰 */
  self: string;
  /** 对应图例项的主键：命中的图例保持原色，不跟着退灰 */
  match: string | null;
  color: string;
  /** 浮卡百分比；null 表示该图元信息已全部在图上，不弹卡 */
  pct: string | null;
};

const rafMap = new WeakMap<Element, number>();

/** 数字滚动：直接写 DOM 文本，不经过 React 状态，避免逐帧重渲染 */
function rollTo(el: Element | null, to: number) {
  if (!el) return;
  const from = Number.parseInt(el.textContent ?? "", 10) || 0;
  const prev = rafMap.get(el);
  if (prev !== undefined) cancelAnimationFrame(prev);
  if (from === to) {
    el.textContent = String(to);
    return;
  }
  const t0 = performance.now();
  const step = (t: number) => {
    const p = Math.min(1, (t - t0) / 420);
    const e = 1 - Math.pow(1 - p, 3);
    el.textContent = String(Math.round(from + (to - from) * e));
    if (p < 1) rafMap.set(el, requestAnimationFrame(step));
    else rafMap.delete(el);
  };
  rafMap.set(el, requestAnimationFrame(step));
}

const pctOf = (n: number, d: number) => String(Math.round((n / d) * 1000) / 10);

/** 同面板内且不是自己 → 退灰 */
function dimCls(hover: HoverInfo | null, panel: HoverPanel, self: string) {
  return hover && hover.panel === panel && hover.self !== self
    ? "opacity-30 grayscale"
    : "";
}

export function TargetStats({ targets }: { targets: TargetRow[] }) {
  // hooks 必须无条件调用，空数据提前 return 放在它们后面
  const [hover, setHover] = useState<HoverInfo | null>(null);
  const sectionRef = useRef<HTMLElement | null>(null);
  const pendRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const countRefs = useRef(new Map<string, HTMLSpanElement | null>());
  const centerNumRef = useRef<HTMLSpanElement | null>(null);
  const centerLabRef = useRef<HTMLSpanElement | null>(null);
  const cardPosRef = useRef({ x: 0, y: 0, h: 0, below: false });

  const majors = targets.flatMap((t) => t.majors);
  const total = majors.length;
  if (total === 0) return null;

  const clearLater = () => {
    pendRef.current = setTimeout(() => setHover(null), 70);
  };
  const cancelClear = () => {
    if (pendRef.current) {
      clearTimeout(pendRef.current);
      pendRef.current = null;
    }
  };
  /** 浮卡锚点：元素上方居中，贴近卡片顶缘时翻到下方 */
  const anchor = (el: Element) => {
    const sec = sectionRef.current;
    if (!sec) return;
    const sr = sec.getBoundingClientRect();
    const er = el.getBoundingClientRect();
    cardPosRef.current = {
      x: Math.min(Math.max(er.left + er.width / 2 - sr.left, 90), sr.width - 90),
      y: er.top - sr.top,
      h: er.height,
      below: er.top - sr.top < 96,
    };
  };

  const interviewed = majors.filter((m) => hasInterviewed(m.status)).length;
  const offered = majors.filter((m) => m.status === "优营").length;

  // 漏斗三层：投递 → 进复试 → 优营
  const stages = [
    { label: "投递", n: total, color: "#52525b" },
    { label: "进复试", n: interviewed, color: "#7c3aed" },
    { label: "优营", n: offered, color: "#10b981" },
  ];
  // 宽度按数量的 0.4 次幂缩放：线性缩放下 4/24 只剩一条细线，纯 sqrt 又让首层像箭头
  const widths = stages.map((s) => FUNNEL_W * Math.max((s.n / total) ** 0.4, 0.3));
  const bands = stages.map((s, i) => {
    const y0 = i * (FUNNEL_H + FUNNEL_GAP);
    const wTop = widths[i];
    const wBot = widths[i + 1] ?? wTop * 0.74;
    const layers = FUNNEL_HALO.map(({ infl, opacity }) => ({
      d: funnelBandPath(FUNNEL_CX, wTop + infl * 2, wBot + infl * 2, y0, FUNNEL_H),
      opacity,
    }));
    return { ...s, y: y0 + FUNNEL_H / 2, layers, pct: Math.round((s.n / total) * 1000) / 10 };
  });
  const funnelH = stages.length * FUNNEL_H + (stages.length - 1) * FUNNEL_GAP;

  // 漏斗之外的去向，让「24 个专业」能对上账
  const rest = RESULT_ORDER.filter((k) => k !== "offer")
    .map((k) => ({ key: k, n: majors.filter((m) => resultOf(m.status) === k).length }))
    .filter((r) => r.n > 0);

  // 批次分布：条长表示该批次规模，条内按结果分段
  const byChannel = CHANNELS.map((ch) => {
    const items = targets.filter((t) => t.channel === ch).flatMap((t) => t.majors);
    const segs = RESULT_ORDER.map((k) => ({
      key: k,
      n: items.filter((m) => resultOf(m.status) === k).length,
    })).filter((s) => s.n > 0);
    return { channel: ch, n: items.length, segs };
  }).filter((r) => r.n > 0);
  const maxChannel = Math.max(...byChannel.map((r) => r.n), 1);

  // 学位构成
  const byDegree = Object.keys(DEGREE_TONE)
    .map((name) => ({ name, n: majors.filter((m) => degreeOf(m.degreeType) === name).length }))
    .filter((d) => d.n > 0);
  const R = 40;
  const SW = 12;
  const C = 2 * Math.PI * R;
  let cursor = 0;
  const arcs = byDegree.map((d) => {
    const len = (d.n / total) * C;
    const arc = { ...d, len, offset: cursor, color: DEGREE_TONE[d.name] };
    cursor += len;
    return arc;
  });

  const enterBand = (label: string, color: string) => {
    cancelClear();
    setHover({ panel: "funnel", self: `band:${label}`, match: label, color, pct: null });
  };
  const enterSeg = (
    row: (typeof byChannel)[number],
    s: (typeof row.segs)[number],
    el: Element,
  ) => {
    cancelClear();
    anchor(el);
    rollTo(countRefs.current.get(row.channel) ?? null, s.n);
    setHover({
      panel: "batch",
      self: `seg:${row.channel}:${s.key}`,
      match: s.key,
      color: RESULTS[s.key].color,
      pct: pctOf(s.n, row.n),
    });
  };
  const leaveSeg = (row: (typeof byChannel)[number]) => {
    rollTo(countRefs.current.get(row.channel) ?? null, row.n);
    clearLater();
  };
  const enterArc = (a: (typeof arcs)[number], el: Element) => {
    cancelClear();
    anchor(el);
    rollTo(centerNumRef.current, a.n);
    if (centerLabRef.current) centerLabRef.current.textContent = a.name;
    setHover({
      panel: "degree",
      self: `arc:${a.name}`,
      match: a.name,
      color: a.color,
      pct: pctOf(a.n, total),
    });
  };
  const leaveArc = () => {
    rollTo(centerNumRef.current, total);
    if (centerLabRef.current) centerLabRef.current.textContent = "专业";
    clearLater();
  };

  return (
    <StatsReveal>
    <section
      ref={sectionRef}
      className="@container relative overflow-hidden rounded-xl border border-border-subtle bg-white"
    >
      <div className="flex items-center gap-2 px-4 py-2.5">
        <span className="text-[12px] font-medium text-neutral-700">数据总览</span>
        <span className="ml-auto text-[11px] tabular-nums text-neutral-400">
          {targets.length} 次投递 · {total} 个专业
        </span>
      </div>

      <div className="grid gap-px border-t border-border-subtle bg-border-subtle @min-[880px]:grid-cols-3">
        <Panel
          title="申请漏斗"
          panel="funnel"
          hover={hover}
          legend={rest.map((r) => ({ key: r.key, label: RESULTS[r.key].label, color: RESULTS[r.key].color, n: r.n }))}
        >
          <svg
            viewBox={`0 0 ${FUNNEL_VB_W} ${funnelH}`}
            className="mx-auto w-full max-w-[280px] overflow-visible"
            role="img"
            aria-label={`投递 ${total} 个专业，进复试 ${interviewed} 个，优营 ${offered} 个`}
          >
            {bands.map((b, i) => (
              <g
                key={b.label}
                className={cn(
                  "stat-band transition-[opacity,filter] duration-200",
                  dimCls(hover, "funnel", `band:${b.label}`),
                )}
                style={{ animationDelay: `${i * 60}ms` }}
              >
                {b.layers.map((l, k) => (
                  <path
                    key={k}
                    d={l.d}
                    fill={b.color}
                    fillOpacity={l.opacity}
                    pointerEvents={k === 2 ? undefined : "none"}
                    {...(k === 2
                      ? {
                          stroke: b.color,
                          strokeWidth: 1,
                          onMouseEnter: () => enterBand(b.label, b.color),
                          onMouseLeave: clearLater,
                        }
                      : {})}
                  />
                ))}
              </g>
            ))}
            {bands.map((b) => (
              <text
                key={b.label}
                x={-4}
                y={b.y}
                dominantBaseline="central"
                fontSize={11.5}
                fill="#71717a"
              >
                {b.label}
              </text>
            ))}
            {bands.map((b) => {
              const hot = hover?.panel === "funnel" && hover.self === `band:${b.label}`;
              return (
                <text
                  key={b.label}
                  x={FUNNEL_VB_W - 54}
                  y={b.y}
                  textAnchor="end"
                  dominantBaseline="central"
                  fontSize={13}
                  fontWeight={600}
                  fill="#18181b"
                >
                  {b.n}
                  <tspan
                    x={FUNNEL_VB_W - 46}
                    textAnchor="start"
                    fontSize={10}
                    fontWeight={hot ? 600 : 400}
                    fill={hot ? b.color : "#a1a1aa"}
                  >
                    {b.pct}%
                  </tspan>
                </text>
              );
            })}
          </svg>
        </Panel>

        <Panel
          title="批次分布"
          panel="batch"
          hover={hover}
          legend={RESULT_ORDER.map((k) => ({
            key: k,
            label: RESULTS[k].label,
            color: RESULTS[k].color,
          }))}
        >
          <div className="flex flex-col gap-4">
            {byChannel.map((row, i) => (
              <div key={row.channel} className="flex items-center gap-2.5">
                <span className="w-10 shrink-0 text-[12px] text-neutral-500">{row.channel}</span>
                <div className="h-3 flex-1 overflow-hidden rounded-full bg-neutral-100">
                  <div
                    className="stat-bar flex h-full gap-px"
                    style={{
                      width: `${(row.n / maxChannel) * 100}%`,
                      animationDelay: `${i * 70}ms`,
                    }}
                  >
                    {row.segs.map((s) => (
                      <div
                        key={s.key}
                        className={cn(
                          "h-full transition-[opacity,filter] duration-200",
                          dimCls(hover, "batch", `seg:${row.channel}:${s.key}`),
                        )}
                        onMouseEnter={(e) => enterSeg(row, s, e.currentTarget)}
                        onMouseLeave={() => leaveSeg(row)}
                        style={{ flexGrow: s.n, flexBasis: 0, background: RESULTS[s.key].color }}
                      />
                    ))}
                  </div>
                </div>
                <span
                  ref={(el) => {
                    countRefs.current.set(row.channel, el);
                  }}
                  className="w-5 shrink-0 text-right text-[13px] font-semibold tabular-nums text-content-emphasis"
                >
                  {row.n}
                </span>
              </div>
            ))}
          </div>
        </Panel>

        <Panel
          title="学位构成"
          panel="degree"
          hover={hover}
          legend={byDegree.map((d) => ({ key: d.name, label: d.name, color: DEGREE_TONE[d.name], n: d.n }))}
        >
          <div className="relative mx-auto size-[112px]">
            <svg viewBox="0 0 112 112" className="size-full -rotate-90">
              <circle cx="56" cy="56" r={R} fill="none" stroke="#f4f4f5" strokeWidth={SW} />
              {arcs.map((a, i) => {
                const len = Math.max(a.len - 1.5, 0.6);
                const self = `arc:${a.name}`;
                return (
                  <circle
                    key={a.name}
                    cx="56"
                    cy="56"
                    r={R}
                    fill="none"
                    stroke={a.color}
                    strokeWidth={hover?.self === self ? SW + 2 : SW}
                    strokeDasharray={`${len} ${C - len}`}
                    strokeDashoffset={-a.offset}
                    className={cn(
                      "stat-arc transition-[opacity,filter,stroke-width] duration-200",
                      dimCls(hover, "degree", self),
                    )}
                    onMouseEnter={(e) => enterArc(a, e.currentTarget)}
                    onMouseLeave={leaveArc}
                  />
                );
              })}
            </svg>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span
                ref={centerNumRef}
                className="text-[18px] font-semibold leading-none tabular-nums text-content-emphasis"
              >
                {total}
              </span>
              <span ref={centerLabRef} className="mt-1 text-[10px] text-neutral-400">
                专业
              </span>
            </div>
          </div>
        </Panel>
      </div>

      {/* 悬停浮卡：只有一枚，内容就是彩点加百分比 */}
      <div
        aria-hidden
        className={cn(
          "pointer-events-none absolute z-10 rounded-[10px] border border-neutral-200/70 bg-white px-2.5 py-1.5 shadow-[0_10px_28px_rgba(17,24,39,0.13),0_2px_8px_rgba(17,24,39,0.05)] transition-[opacity,scale] duration-150",
          hover?.pct ? "scale-100 opacity-100" : "scale-95 opacity-0",
        )}
        style={{
          left: cardPosRef.current.x,
          top: cardPosRef.current.below ? cardPosRef.current.y + cardPosRef.current.h + 8 : cardPosRef.current.y,
          transform: cardPosRef.current.below
            ? "translate(-50%, 0)"
            : "translate(-50%, calc(-100% - 8px))",
        }}
      >
        <span className="flex items-center gap-1.5 text-[12px] font-medium text-neutral-700">
          <span className="size-[7px] rounded-full" style={{ background: hover?.color ?? "transparent" }} />
          <span className="font-semibold tabular-nums text-neutral-900">
            {hover?.pct ? `${hover.pct}%` : ""}
          </span>
        </span>
      </div>
    </section>
    </StatsReveal>
  );
}

/** 一格统计：标题 + 内容 + 底部图例（图例贴底，三格高度不齐时也对齐） */
function Panel({
  title,
  legend,
  children,
  className,
  panel,
  hover,
}: {
  title: string;
  legend: { key: string; label: string; color: string; n?: number }[];
  children: React.ReactNode;
  className?: string;
  panel: HoverPanel;
  hover: HoverInfo | null;
}) {
  return (
    <div className={cn("flex flex-col bg-white p-4", className)}>
      <span className="text-[13px] font-medium text-content-emphasis">{title}</span>
      <div className="flex flex-1 flex-col justify-center py-3.5 @max-[879px]:max-w-[520px]">
        {children}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-neutral-100 pt-2.5">
        {legend.map((l) => (
          <span
            key={l.label}
            className={cn(
              "flex items-center gap-1 text-[11px] text-neutral-500 transition-[opacity,filter] duration-200",
              hover && hover.panel === panel && hover.match !== l.key && "opacity-30 grayscale",
            )}
          >
            <span className="size-1.5 shrink-0 rounded-full" style={{ background: l.color }} />
            {l.label}
            {l.n !== undefined ? (
              <span className="font-medium tabular-nums text-neutral-700">{l.n}</span>
            ) : null}
          </span>
        ))}
      </div>
    </div>
  );
}
