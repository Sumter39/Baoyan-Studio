import { connection } from "next/server";
import { ArrowDown, ArrowUp } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { AI_FEATURE_LABELS, aiFeatureColor } from "@/lib/ai/usage";
import { AI_FEATURE_KEYS } from "@/lib/ai/features";
import { DAY_MS, fmtNumber, pad2 } from "@/features/ai/format";
import { normalizeRange, rangeDays, RANGES, FEATURE_FILTERS } from "@/features/ai/stats/filters";
import { SelectFilter } from "@/features/ai/stats/select-filter";
import { SegmentedFilter } from "@/features/ai/stats/segmented-filter";
import { Sparkline } from "@/features/ai/stats/sparkline";
import HeatCalendar from "@/features/ai/stats/heat-calendar";
import TrendBlock from "@/features/ai/stats/trend-block";
import DonutChart from "@/features/ai/stats/donut-chart";
import { DonutRing } from "@/components/ui/donut-ring";

export const instant = false;

const dateKey = (d: Date) =>
  `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

/** 卡片标题字体（借同济 my-dashboard：英文衬线 + 中文黑体加粗） */
const TITLE_FONT = { fontFamily: '"Times New Roman", "Microsoft YaHei", "PingFang SC", sans-serif' } as const;

/** 统计口径（同济同款下拉）：指标 × 是否分功能 */
const METRICS = [
  { key: "calls-total", label: "调用次数-总量" },
  { key: "calls-split", label: "调用次数-分功能" },
  { key: "tokens-total", label: "消耗Token-总量" },
  { key: "tokens-split", label: "消耗Token-分功能" },
  { key: "duration", label: "平均耗时" },
];
const normalizeMetric = (m: string | undefined) =>
  METRICS.some((x) => x.key === m) ? m! : "tokens-split";

/** 圆圈感叹号 + 悬停自定义提示（纯 CSS，不用浏览器默认 tooltip） */
function InfoTip({ text }: { text: string }) {
  return (
    <span className="group/tip relative inline-flex cursor-help items-center align-middle">
      <svg
        width="13"
        height="13"
        viewBox="0 0 16 16"
        fill="none"
        aria-hidden
        className="text-neutral-300 transition-colors duration-150 group-hover/tip:text-neutral-500"
      >
        <circle cx="8" cy="8" r="6.5" stroke="currentColor" strokeWidth="1.4" />
        <rect x="7.3" y="4.4" width="1.4" height="4.6" rx="0.7" fill="currentColor" />
        <circle cx="8" cy="11.1" r="0.9" fill="currentColor" />
      </svg>
      <span className="pointer-events-none absolute left-full top-1/2 z-20 ml-1.5 -translate-y-1/2 whitespace-nowrap rounded-lg bg-neutral-900 px-2.5 py-1.5 text-[11px] leading-none text-white opacity-0 shadow-[0_4px_14px_rgba(0,0,0,0.18)] transition-all duration-150 group-hover/tip:opacity-100">
        {text}
      </span>
    </span>
  );
}

/** 卡片外壳（模块级：MetricCard 与趋势卡共用） */
const card = "rounded-[14px] border border-border-subtle bg-white transition-colors duration-300 hover:border-border-default";

/** 环比 chip：用量升/降没有好坏之分，只用中性灰，不做红绿语义 */
function DeltaChip({ pct }: { pct: number | null }) {
  if (pct === null) return null;
  const abs = Math.abs(pct);
  const text = abs >= 999.5 ? ">999%" : abs >= 100 ? `${Math.round(abs)}%` : `${abs.toFixed(1)}%`;
  const up = pct >= 0;
  return (
    <span className="flex shrink-0 items-center gap-0.5 rounded-full bg-neutral-100 px-1.5 py-[3px] text-[10.5px] leading-none tabular-nums text-neutral-500">
      {up ? <ArrowUp size={10} strokeWidth={2.4} /> : <ArrowDown size={10} strokeWidth={2.4} />}
      {text}
      <span className="text-neutral-400">环比</span>
    </span>
  );
}

/** 指标卡：标签 + 环比（或说明）+ 数值 + 底部迷你走势（撑满卡片余白） */
function MetricCard({
  label,
  tip,
  value,
  unit,
  delta,
  note,
  spark,
  sparkArea = false,
  delay = 0,
}: {
  label: string;
  tip?: string;
  value: string;
  unit: string;
  delta?: number | null;
  note?: string;
  spark?: (number | null)[];
  sparkArea?: boolean;
  delay?: number;
}) {
  return (
    <div className={`chart-rise flex flex-col px-6 py-5 ${card}`} style={{ animationDelay: `${delay}ms` }}>
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-1 whitespace-nowrap text-[14px] text-neutral-700">
          {label}
          {tip ? <InfoTip text={tip} /> : null}
        </div>
        {delta !== undefined ? (
          <DeltaChip pct={delta ?? null} />
        ) : note ? (
          <span className="shrink-0 text-[10.5px] leading-none text-neutral-400">{note}</span>
        ) : null}
      </div>
      <div className="mt-2 text-[clamp(24px,2.1vw,30px)] font-bold leading-none tabular-nums text-content-emphasis">
        {value}
        <span className="ml-1.5 text-[13px] font-normal text-neutral-400">{unit}</span>
      </div>
      {spark ? (
        <div className="mt-auto pt-4 text-neutral-400">
          <Sparkline values={spark} area={sparkArea} className="h-7 w-full" />
        </div>
      ) : null}
    </div>
  );
}

export default async function AiStatsPage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string; feature?: string; metric?: string }>;
}) {
  await connection();
  const sp = await searchParams;
  const range = normalizeRange(sp.range);
  const feature = sp.feature && sp.feature in AI_FEATURE_LABELS ? sp.feature! : "";
  const metric = normalizeMetric(sp.metric);
  const days = rangeDays(range);
  // 一次请求共用同一时点，避免统计窗口与日历年/趋势轴取到不同“现在”。
  const now = new Date();

  const since = days ? new Date(now.getTime() - days * DAY_MS) : null;
  const where: { createdAt?: { gte: Date }; feature?: string } = {};
  if (since) where.createdAt = { gte: since };
  if (feature) where.feature = feature;

  // Token 活动：本日历年（1–12 月）全量，不受上方筛选影响
  const YEAR = now.getFullYear();
  // 环比：上一个等长窗口（「全部」没有可比上一期，不查也不显示）
  const prevWhere =
    days && since
      ? { ...where, createdAt: { gte: new Date(since.getTime() - days * DAY_MS), lt: since } }
      : null;
  const [totals, prevTotals, byFeature, rows, heatRows] = await Promise.all([
    prisma.aiUsage.aggregate({
      where,
      _count: true,
      _sum: { promptTokens: true, completionTokens: true, totalTokens: true, durationMs: true },
    }),
    prevWhere
      ? prisma.aiUsage.aggregate({
          where: prevWhere,
          _count: true,
          _sum: { totalTokens: true, durationMs: true },
        })
      : Promise.resolve(null),
    prisma.aiUsage.groupBy({
      by: ["feature"],
      where,
      _sum: { totalTokens: true, promptTokens: true, completionTokens: true, durationMs: true },
      _count: true,
    }),
    prisma.aiUsage.findMany({
      where,
      select: { feature: true, totalTokens: true, durationMs: true, createdAt: true },
      orderBy: { createdAt: "asc" },
    }),
    prisma.aiUsage.findMany({
      where: { createdAt: { gte: new Date(YEAR, 0, 1) } },
      select: { totalTokens: true, createdAt: true },
    }),
  ]);

  const calls = totals._count;
  const totalTokens = totals._sum.totalTokens ?? 0;
  const inTokens = totals._sum.promptTokens ?? 0;
  const outTokens = totals._sum.completionTokens ?? 0;
  const splitAvailable = inTokens + outTokens > 0;
  const avgMs = calls > 0 ? Math.round((totals._sum.durationMs ?? 0) / calls) : 0;
  const prevCalls = prevTotals?._count ?? 0;
  const prevTokens = prevTotals?._sum.totalTokens ?? 0;
  const prevAvgMs = prevCalls > 0 ? (prevTotals?._sum.durationMs ?? 0) / prevCalls : 0;
  const pctDelta = (cur: number, prev: number) => (prev > 0 ? ((cur - prev) / prev) * 100 : null);
  const deltas = {
    calls: pctDelta(calls, prevCalls),
    tokens: pctDelta(totalTokens, prevTokens),
    duration: pctDelta(avgMs, prevAvgMs),
  };

  /* ---------- 趋势：按天（跨度 > 45 天且选「全部」时按周） ---------- */
  const today0 = new Date(now);
  today0.setHours(0, 0, 0, 0);
  const firstAt = rows.length ? rows[0].createdAt.getTime() : now.getTime();
  const spanDays =
    days ?? Math.max(1, Math.min(365, Math.ceil((today0.getTime() - firstAt) / DAY_MS) + 1));
  const byWeek = !days && spanDays > 45;
  const bucketLen = byWeek ? Math.ceil(spanDays / 7) : spanDays;

  /* ---------- 指标卡迷你走势：区间逐日（与趋势同窗口，空天真值留空） ---------- */
  const daily = Array.from({ length: spanDays }, () => ({ calls: 0, tokens: 0, dur: 0, n: 0 }));
  for (const r of rows) {
    const d0 = new Date(r.createdAt);
    d0.setHours(0, 0, 0, 0);
    const ago = Math.floor((today0.getTime() - d0.getTime()) / DAY_MS);
    const idx = spanDays - 1 - ago;
    if (idx < 0 || idx >= spanDays) continue;
    daily[idx].calls += 1;
    daily[idx].tokens += r.totalTokens;
    daily[idx].dur += r.durationMs;
    daily[idx].n += 1;
  }
  const callsSpark = daily.map((d) => d.calls);
  const tokensSpark = daily.map((d) => d.tokens);
  const durationSpark = daily.map((d) => (d.n > 0 ? Math.round(d.dur / d.n / 100) / 10 : null));
  /** 日均 Tokens 的走势 = 从区间首日累计到当日的平均值（末点即卡面数值） */
  const avgSpark: number[] = [];
  {
    let sum = 0;
    daily.forEach((d, i) => {
      sum += d.tokens;
      avgSpark.push(Math.round(sum / (i + 1)));
    });
  }

  const [metricKind, metricSplit] =
    metric === "calls-total"
      ? ["calls", false]
      : metric === "calls-split"
        ? ["calls", true]
        : metric === "tokens-total"
          ? ["tokens", false]
          : metric === "duration"
            ? ["duration", false]
            : ["tokens", true];

  /** buckets[i] = 该周期内的值（分功能时为 Map） */
  const buckets: (Map<string, number> | number)[] = Array.from(
    { length: bucketLen },
    () => (metricSplit ? new Map<string, number>() : 0),
  );
  const bucketCount: number[] = Array.from({ length: bucketLen }, () => 0);
  for (const r of rows) {
    const d0 = new Date(r.createdAt);
    d0.setHours(0, 0, 0, 0);
    const ago = Math.floor((today0.getTime() - d0.getTime()) / DAY_MS);
    const idx = byWeek ? Math.floor(ago / 7) : ago;
    if (idx < 0 || idx >= bucketLen) continue;
    const pos = bucketLen - 1 - idx;
    const v =
      metricKind === "calls" ? 1 : metricKind === "duration" ? r.durationMs : r.totalTokens;
    if (metricSplit) {
      (buckets[pos] as Map<string, number>).set(
        r.feature,
        ((buckets[pos] as Map<string, number>).get(r.feature) ?? 0) + v,
      );
    } else if (metricKind === "duration") {
      buckets[pos] = (buckets[pos] as number) + v;
      bucketCount[pos] += 1;
    } else {
      buckets[pos] = (buckets[pos] as number) + v;
    }
  }
  // 平均耗时桶 → 平均值
  if (metricKind === "duration") {
    for (let i = 0; i < buckets.length; i++) {
      buckets[i] = bucketCount[i] > 0 ? Math.round((buckets[i] as number) / bucketCount[i]) : 0;
    }
  }
  const bucketLabel = (i: number) => {
    const ago = byWeek ? (bucketLen - 1 - i) * 7 : bucketLen - 1 - i;
    const d = new Date(today0.getTime() - ago * DAY_MS);
    return `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  };
  const usageByFeature = new Map(byFeature.map((f) => [f.feature, f]));
  // 选了「功能」筛选就只看那一项；未筛选时列全注册功能，0 调用的排最后
  const featureKeys = feature
    ? [...new Set(byFeature.map((f) => f.feature))]
    : [...new Set([...AI_FEATURE_KEYS, ...byFeature.map((f) => f.feature)])];
  // 分功能趋势也列全注册功能（0 调用的排最后），图例上能看出这一项确实统计过、只是当前范围为 0
  const activeFeatures = featureKeys
    .filter((f) => AI_FEATURE_LABELS[f])
    .sort(
      (a, b) =>
        (usageByFeature.get(b)?._sum.totalTokens ?? 0) - (usageByFeature.get(a)?._sum.totalTokens ?? 0),
    );

  /* ---------- 占比环图：注册功能常驻图例，本范围 0 调用的也列出（环上不画） ---------- */
  const donutItems = featureKeys
    .map((key) => {
      const f = usageByFeature.get(key);
      return {
        key,
        label: AI_FEATURE_LABELS[key] ?? key,
        color: aiFeatureColor(key),
        v: f?._sum.totalTokens ?? 0,
        inTok: f?._sum.promptTokens ?? 0,
        outTok: f?._sum.completionTokens ?? 0,
        count: f?._count ?? 0,
        durationMs: f?._sum.durationMs ?? 0,
      };
    })
    .sort((a, b) => b.v - a.v);
  const donutTotal = donutItems.reduce((a, f) => a + f.v, 0);

  /* ---------- Token 活动：本日历年 1–12 月全量（仅天粒度日历） ---------- */
  /** date → { tokens, calls } */
  const heatByDate = new Map<string, { t: number; c: number }>();
  for (const r of heatRows) {
    const k = dateKey(r.createdAt);
    const cur = heatByDate.get(k) ?? { t: 0, c: 0 };
    cur.t += r.totalTokens;
    cur.c += 1;
    heatByDate.set(k, cur);
  }
  const isLeap = (YEAR % 4 === 0 && YEAR % 100 !== 0) || YEAR % 400 === 0;
  const yearDays = isLeap ? 366 : 365;
  const padStart = (new Date(YEAR, 0, 1).getDay() + 6) % 7; // 周一开头

  /** 全年逐日格子：1 月 1 日 → 12 月 31 日 */
  const heatCells: { date: Date; value: number; calls: number }[] = Array.from(
    { length: yearDays },
    (_, i) => {
      const d = new Date(YEAR, 0, 1 + i);
      const h = heatByDate.get(dateKey(d));
      return { date: d, value: h?.t ?? 0, calls: h?.c ?? 0 };
    },
  );
  const heatMax = Math.max(1, ...heatCells.map((c) => c.value));
  const heatAlpha = (v: number) =>
    v <= 0 ? 0 : 0.25 + 0.65 * Math.min(1, Math.pow(v / heatMax, 0.7));

  /* 逐格列容器：天粒度按周分列（GitHub 式） */
  const dayColumns: { date: Date; value: number; calls: number }[][] = [];
  {
    let col: { date: Date; value: number; calls: number }[] = Array.from(
      { length: padStart },
      () => null!,
    );
    for (const c of heatCells) {
      col.push(c);
      if (col.length === 7) {
        dayColumns.push(col);
        col = [];
      }
    }
    if (col.length) dayColumns.push(col);
  }
  /* 筛选下拉共用的 baseParams */
  const keepParams = (extra: Record<string, string | undefined>) => ({
    range: range !== "7d" ? range : undefined,
    feature: feature || undefined,
    metric: metric !== "tokens-split" ? metric : undefined,
    ...extra,
  });

  /* 趋势各系列的数值（几何/悬停交互在 trend-chart 客户端组件里算） */
  const trendLabels = buckets.map((_, i) => bucketLabel(i));
  const trendSeries = (metricSplit ? activeFeatures : ["__total"]).map((f) => ({
    key: f,
    label:
      metricSplit
        ? (AI_FEATURE_LABELS[f] ?? f)
        : // metric 已被 normalizeMetric 收敛进 METRICS，find 必中
          METRICS.find((m) => m.key === metric)!.label,
    color: metricSplit ? aiFeatureColor(f) : "#171717",
    vals: buckets.map((b) => {
      const v = metricSplit ? (b as Map<string, number>).get(f) ?? 0 : (b as number);
      return metricKind === "duration" ? Math.round(v / 100) / 10 : v;
    }),
  }));

  const metricUnitY =
    metricKind === "duration" ? "秒" : metricKind === "calls" ? "次" : "Token";
  const trendTotalText =
    metricKind === "duration"
      ? calls > 0
        ? (avgMs / 1000).toFixed(1)
        : "0"
      : metricKind === "calls"
        ? fmtNumber(calls)
        : fmtNumber(totalTokens);

  return (
    <div className="flex w-full flex-col gap-6">
      <section>
        {/* 指标四格：窄屏单列、md 两列、xl 四列（1024 带侧栏时四列塞不下 30px 数字） */}
        <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard
            label="调用次数"
            value={fmtNumber(calls)}
            unit="次"
            delta={deltas.calls}
            spark={callsSpark}
            delay={0}
          />
          <MetricCard
            label="Token 消耗"
            value={fmtNumber(totalTokens)}
            unit="Token"
            delta={deltas.tokens}
            spark={tokensSpark}
            sparkArea
            delay={70}
          />
          <MetricCard
            label="平均耗时"
            tip="平均耗时 = 总耗时 ÷ 调用次数"
            value={calls > 0 ? (avgMs / 1000).toFixed(1) : "0"}
            unit="秒/次"
            delta={deltas.duration}
            spark={durationSpark}
            delay={140}
          />
          <MetricCard
            label="日均 Tokens"
            tip="日均 Tokens = Token 合计 ÷ 区间天数"
            value={calls > 0 ? fmtNumber(Math.round(totalTokens / spanDays)) : "0"}
            unit="Token"
            note={`近 ${spanDays} 天`}
            spark={avgSpark}
            sparkArea
            delay={210}
          />
        </div>

        {/* 筛选行（卡片下方，同济同款布局） */}
        <div className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-3">
          <SegmentedFilter
            paramKey="range"
            value={range}
            options={RANGES}
            baseParams={keepParams({ range: undefined })}
            label="时间范围"
          />
          <SelectFilter
            label="功能"
            paramKey="feature"
            value={feature}
            options={FEATURE_FILTERS}
            baseParams={keepParams({ feature: undefined })}
          />
          <a
            href="/ai/stats"
            className="flex h-9 items-center rounded-lg border border-border-subtle bg-white px-4 text-[13.5px] text-neutral-700 transition-colors hover:border-neutral-300 hover:text-content-emphasis"
          >
            重置
          </a>
        </div>

        {/* 趋势 + 占比 */}
        <div className="mb-4 grid gap-4 xl:grid-cols-[1.6fr_1fr]">
          {/* Token 趋势（统计口径下拉在标题行，同济同款） */}
          <div className={`flex flex-col px-6 py-5 ${card}`}>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <SelectFilter
                label="统计口径"
                paramKey="metric"
                value={metric}
                options={METRICS}
                baseParams={keepParams({ metric: undefined })}
              />
              <span className="text-[17px] font-bold text-content-emphasis" style={TITLE_FONT}>
                Token 趋势
              </span>
            </div>
            <TrendBlock
              key={`${metric}:${range}:${feature}`}
              labels={trendLabels}
              series={trendSeries}
              split={metricSplit}
              unit={metricUnitY}
              totalText={trendTotalText}
              empty={rows.length === 0}
            />
          </div>

          {/* 功能占比（同济同款：右上「Token」；与趋势卡同网格行等高，
              内容纵向 flex——有数据时环图居中、图例贴底，空态换灰色轨道环 + 说明） */}
          <div className={`flex flex-col px-6 py-5 ${card}`}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-[17px] font-bold text-content-emphasis" style={TITLE_FONT}>
                功能占比
              </span>
              <span className="text-[13px] text-neutral-400">Token</span>
            </div>
            {donutTotal > 0 ? (
              <DonutChart items={donutItems} total={donutTotal} />
            ) : (
              <div className="flex flex-1 flex-col">
                <div className="flex flex-1 items-center justify-center py-2">
                  <DonutRing
                    items={[]}
                    size={170}
                    thickness={10}
                    radius={78}
                    gapDeg={2}
                    cap="round"
                    value={0}
                    numberClassName="text-[18px] font-bold leading-none text-content-emphasis"
                    label="功能占比环图"
                  />
                </div>
                <div className="mt-3 border-t border-border-subtle pt-3">
                  <p className="text-[13px] text-neutral-500">本范围 Token 为 0，无可绘制的占比。</p>
                  {splitAvailable ? (
                    <p className="mt-1.5 text-[13px] text-neutral-400">
                      输入 {fmtNumber(inTokens)} · 输出 {fmtNumber(outTokens)}
                    </p>
                  ) : null}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Token 活动：本日历年 1–12 月全量日历 */}
        <div className={`px-6 py-5 ${card}`}>
          <div className="mb-4 flex items-center gap-3">
            <span className="text-[17px] font-bold text-content-emphasis" style={TITLE_FONT}>
              Token 活动
            </span>
          </div>

          <HeatCalendar
            columns={dayColumns.map((col) =>
              col.map((c) => {
                if (!c) return null;
                const a = heatAlpha(c.value);
                return {
                  d: `${c.date.getMonth() + 1}月${c.date.getDate()}日`,
                  t: fmtNumber(c.value),
                  c: c.calls,
                  bg: a > 0 ? `rgba(16,185,129,${a})` : "#f0f1f3",
                  ring: a > 0 ? "rgba(16,185,129,0.65)" : "rgba(0,0,0,0.22)",
                  glow: a > 0 ? "rgba(16,185,129,0.4)" : "transparent",
                };
              }),
            )}
          />

          {/* 图例 */}
          <div className="mt-3 flex items-center justify-end gap-1.5 text-[12px] text-neutral-400">
            少
            {[0.18, 0.4, 0.65, 0.9].map((a) => (
              <span
                key={a}
                className="size-3 rounded-[3px]"
                style={{ backgroundColor: `rgba(16,185,129,${a})` }}
              />
            ))}
            多
          </div>
        </div>
      </section>
    </div>
  );
}
