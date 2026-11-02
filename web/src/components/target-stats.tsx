import type { TargetRow } from "@/lib/target-rows";
import { CHANNELS, hasInterviewed } from "@/lib/targets";
import { cn } from "@/lib/utils";

/**
 * 院校总览的统计区：申请漏斗、批次分布、学位构成。
 * 三个面板统一按报考专业统计，批次面板也一样（一所学校在多个批次投递会分开计）。
 */

type ResultKey = "offer" | "wait" | "fail" | "out" | "live";

/** 结果档的固定顺序：好结果在前，收尾形态在后，未出结果的垫底 */
const RESULTS: Record<ResultKey, { label: string; color: string }> = {
  offer: { label: "优营", color: "#10b981" },
  wait: { label: "候补", color: "#f59e0b" },
  fail: { label: "不通过", color: "#f87171" },
  out: { label: "未进复试", color: "#d4d4d8" },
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

// 漏斗画布：左侧标签列、中部梯形、右侧数字列
const FUNNEL_W = 150;
const FUNNEL_H = 34;
const FUNNEL_GAP = 6;
const FUNNEL_CX = 112;
const FUNNEL_VB_W = 280;
const FUNNEL_R = 6;

/** 四点多边形加圆角，避免梯形出现尖角 */
function roundedPolygon(points: [number, number][], r: number) {
  const at = points.map((p, i) => {
    const prev = points[(i - 1 + points.length) % points.length];
    const next = points[(i + 1) % points.length];
    const dp = [prev[0] - p[0], prev[1] - p[1]];
    const dn = [next[0] - p[0], next[1] - p[1]];
    const lp = Math.hypot(dp[0], dp[1]) || 1;
    const ln = Math.hypot(dn[0], dn[1]) || 1;
    const rp = Math.min(r, lp / 2, ln / 2);
    return {
      p,
      in: [p[0] + (dp[0] / lp) * rp, p[1] + (dp[1] / lp) * rp],
      out: [p[0] + (dn[0] / ln) * rp, p[1] + (dn[1] / ln) * rp],
    };
  });
  return (
    at
      .map((c, i) => {
        const seg = `${i === 0 ? "M" : "L"}${c.in[0].toFixed(2)},${c.in[1].toFixed(2)}`;
        return `${seg} Q${c.p[0].toFixed(2)},${c.p[1].toFixed(2)} ${c.out[0].toFixed(2)},${c.out[1].toFixed(2)}`;
      })
      .join(" ") + " Z"
  );
}

export function TargetStats({ targets }: { targets: TargetRow[] }) {
  const majors = targets.flatMap((t) => t.majors);
  const total = majors.length;
  if (total === 0) return null;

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
    const y = i * (FUNNEL_H + FUNNEL_GAP);
    const wTop = widths[i];
    const wBot = widths[i + 1] ?? wTop * 0.74;
    const path = roundedPolygon(
      [
        [FUNNEL_CX - wTop / 2, y],
        [FUNNEL_CX + wTop / 2, y],
        [FUNNEL_CX + wBot / 2, y + FUNNEL_H],
        [FUNNEL_CX - wBot / 2, y + FUNNEL_H],
      ],
      FUNNEL_R,
    );
    return { ...s, y: y + FUNNEL_H / 2, path, pct: Math.round((s.n / total) * 1000) / 10 };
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

  return (
    <section className="@container overflow-hidden rounded-xl border border-border-subtle bg-white">
      <div className="flex items-center gap-2 px-4 py-2.5">
        <span className="text-[12px] font-medium text-neutral-700">数据总览</span>
        <span className="ml-auto text-[11px] tabular-nums text-neutral-400">
          {targets.length} 次投递 · {total} 个专业
        </span>
      </div>

      <div className="grid gap-px border-t border-border-subtle bg-border-subtle @min-[880px]:grid-cols-3">
        <Panel
          title="申请漏斗"
          legend={rest.map((r) => ({ label: RESULTS[r.key].label, color: RESULTS[r.key].color, n: r.n }))}
        >
          <svg
            viewBox={`0 0 ${FUNNEL_VB_W} ${funnelH}`}
            className="mx-auto w-full max-w-[280px]"
            role="img"
            aria-label={`投递 ${total} 个专业，进复试 ${interviewed} 个，优营 ${offered} 个`}
          >
            {bands.map((b) => (
              <path
                key={b.label}
                d={b.path}
                fill={b.color}
                stroke={b.color}
                strokeWidth={1}
              />
            ))}
            {bands.map((b) => (
              <text
                key={b.label}
                x={4}
                y={b.y}
                dominantBaseline="central"
                fontSize={11.5}
                fill="#71717a"
              >
                {b.label}
              </text>
            ))}
            {bands.map((b) => (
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
                <tspan x={FUNNEL_VB_W - 46} textAnchor="start" fontSize={10} fontWeight={400} fill="#a1a1aa">
                  {b.pct}%
                </tspan>
              </text>
            ))}
          </svg>
        </Panel>

        <Panel
          title="批次分布"
          legend={RESULT_ORDER.map((k) => ({
            label: RESULTS[k].label,
            color: RESULTS[k].color,
          }))}
        >
          <div className="flex flex-col gap-4">
            {byChannel.map((row) => (
              <div key={row.channel} className="flex items-center gap-2.5">
                <span className="w-10 shrink-0 text-[12px] text-neutral-500">{row.channel}</span>
                <div className="h-3 flex-1 overflow-hidden rounded-full bg-neutral-100">
                  <div
                    className="flex h-full gap-px"
                    style={{ width: `${(row.n / maxChannel) * 100}%` }}
                  >
                    {row.segs.map((s) => (
                      <div
                        key={s.key}
                        title={`${RESULTS[s.key].label} ${s.n}`}
                        className="h-full"
                        style={{ flexGrow: s.n, flexBasis: 0, background: RESULTS[s.key].color }}
                      />
                    ))}
                  </div>
                </div>
                <span className="w-5 shrink-0 text-right text-[13px] font-semibold tabular-nums text-content-emphasis">
                  {row.n}
                </span>
              </div>
            ))}
          </div>
        </Panel>

        <Panel
          title="学位构成"
          legend={byDegree.map((d) => ({ label: d.name, color: DEGREE_TONE[d.name], n: d.n }))}
        >
          <div className="relative mx-auto size-[112px]">
            <svg viewBox="0 0 112 112" className="size-full -rotate-90">
              <circle cx="56" cy="56" r={R} fill="none" stroke="#f4f4f5" strokeWidth={SW} />
              {arcs.map((a) => {
                const len = Math.max(a.len - 1.5, 0.6);
                return (
                  <circle
                    key={a.name}
                    cx="56"
                    cy="56"
                    r={R}
                    fill="none"
                    stroke={a.color}
                    strokeWidth={SW}
                    strokeDasharray={`${len} ${C - len}`}
                    strokeDashoffset={-a.offset}
                  />
                );
              })}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-[18px] font-semibold leading-none tabular-nums text-content-emphasis">
                {total}
              </span>
              <span className="mt-1 text-[10px] text-neutral-400">专业</span>
            </div>
          </div>
        </Panel>
      </div>
    </section>
  );
}

/** 一格统计：标题 + 内容 + 底部图例（图例贴底，三格高度不齐时也对齐） */
function Panel({
  title,
  legend,
  children,
  className,
}: {
  title: string;
  legend: { label: string; color: string; n?: number }[];
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col bg-white p-4", className)}>
      <span className="text-[13px] font-medium text-content-emphasis">{title}</span>
      <div className="flex flex-1 flex-col justify-center py-3.5 @max-[879px]:max-w-[520px]">
        {children}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-neutral-100 pt-2.5">
        {legend.map((l) => (
          <span key={l.label} className="flex items-center gap-1 text-[11px] text-neutral-500">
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
