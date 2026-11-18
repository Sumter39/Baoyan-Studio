import { connection } from "next/server";
import { prisma } from "@/lib/prisma";
import { AI_FEATURE_LABELS, aiFeatureColor } from "@/lib/ai/usage";
import { DAY_MS, fmtNumber, pad2 } from "@/features/ai/format";
import { normalizeRange, rangeDays, RANGES, FEATURE_FILTERS } from "@/features/ai/stats/filters";
import { SelectFilter } from "@/features/ai/stats/select-filter";
import { TREND_H, TREND_PAD, TREND_W } from "@/features/ai/stats/trend-canvas";
import HeatCalendar from "@/features/ai/stats/heat-calendar";
import TrendChart from "@/features/ai/stats/trend-chart";
import DonutChart from "@/features/ai/stats/donut-chart";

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

  const since = days ? new Date(Date.now() - days * DAY_MS) : null;
  const where: { createdAt?: { gte: Date }; feature?: string } = {};
  if (since) where.createdAt = { gte: since };
  if (feature) where.feature = feature;

  // Token 活动：本日历年（1–12 月）全量，不受上方筛选影响
  const now = new Date();
  const YEAR = now.getFullYear();
  const [totals, byFeature, rows, heatRows] = await Promise.all([
    prisma.aiUsage.aggregate({
      where,
      _count: true,
      _sum: { promptTokens: true, completionTokens: true, totalTokens: true, durationMs: true },
    }),
    prisma.aiUsage.groupBy({
      by: ["feature"],
      where,
      _sum: { totalTokens: true, promptTokens: true, completionTokens: true },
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

  /* ---------- 趋势：按天（跨度 > 45 天且选「全部」时按周） ---------- */
  const today0 = new Date();
  today0.setHours(0, 0, 0, 0);
  const firstAt = rows.length ? rows[0].createdAt.getTime() : Date.now();
  const spanDays =
    days ?? Math.max(1, Math.min(365, Math.ceil((today0.getTime() - firstAt) / DAY_MS) + 1));
  const byWeek = !days && spanDays > 45;
  const bucketLen = byWeek ? Math.ceil(spanDays / 7) : spanDays;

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
  const bucketMax = Math.max(
    1,
    ...buckets.map((b) =>
      metricSplit
        ? Math.max(0, [...(b as Map<string, number>).values()].reduce((a, c) => a + c, 0))
        : (b as number),
    ),
  );
  const bucketLabel = (i: number) => {
    const ago = byWeek ? (bucketLen - 1 - i) * 7 : bucketLen - 1 - i;
    const d = new Date(today0.getTime() - ago * DAY_MS);
    return `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  };
  const activeFeatures = [...new Set(rows.map((r) => r.feature))].filter((f) => AI_FEATURE_LABELS[f]);
  const xAt = (i: number) =>
    TREND_PAD.l + (i * (TREND_W - TREND_PAD.l - TREND_PAD.r)) / Math.max(1, bucketLen - 1);

  /* ---------- 占比环图 ---------- */
  const donutData = byFeature
    .filter((f) => (f._sum.totalTokens ?? 0) > 0)
    .sort((a, b) => (b._sum.totalTokens ?? 0) - (a._sum.totalTokens ?? 0));
  const donutTotal = donutData.reduce((a, f) => a + (f._sum.totalTokens ?? 0), 0);
  const donutItems = donutData.map((f) => ({
    key: f.feature,
    label: AI_FEATURE_LABELS[f.feature] ?? f.feature,
    color: aiFeatureColor(f.feature),
    v: f._sum.totalTokens ?? 0,
    inTok: f._sum.promptTokens ?? 0,
    outTok: f._sum.completionTokens ?? 0,
    count: f._count,
  }));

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
  const filterBase = keepParams({});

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

  const card = "rounded-[14px] border border-border-subtle bg-white transition-colors duration-300 hover:border-border-default";

  return (
    <div className="flex w-full flex-col gap-6">
      <section>
        {/* 指标四格 */}
        <div className="mb-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
          <div className={`chart-rise px-6 py-5 ${card}`}>
            <div className="text-[14px] text-neutral-700">调用次数</div>
            <div className="mt-2 text-[30px] font-bold leading-none tabular-nums text-content-emphasis">
              {fmtNumber(calls)}
              <span className="ml-1.5 text-[13px] font-normal text-neutral-400">次</span>
            </div>
          </div>
          <div
            className={`chart-rise px-6 py-5 ${card}`}
            style={{ animationDelay: "70ms" }}
          >
            <div className="text-[14px] text-neutral-700">Token 消耗</div>
            <div className="mt-2 text-[30px] font-bold leading-none tabular-nums text-content-emphasis">
              {fmtNumber(totalTokens)}
              <span className="ml-1.5 text-[13px] font-normal text-neutral-400">Token</span>
            </div>
            {splitAvailable ? (
              <div className="mt-2 text-[13px] text-neutral-400">
                输入 {fmtNumber(inTokens)} + 输出 {fmtNumber(outTokens)}
              </div>
            ) : null}
          </div>
          <div
            className={`chart-rise px-6 py-5 ${card}`}
            style={{ animationDelay: "140ms" }}
          >
            <div className="flex items-center gap-1 text-[14px] text-neutral-700">
              平均耗时
              <InfoTip text="平均耗时 = 总耗时 ÷ 调用次数" />
            </div>
            <div className="mt-2 text-[30px] font-bold leading-none tabular-nums text-content-emphasis">
              {calls > 0 ? (avgMs / 1000).toFixed(1) : "0"}
              <span className="ml-1.5 text-[13px] font-normal text-neutral-400">秒/次</span>
            </div>
          </div>
          <div
            className={`chart-rise px-6 py-5 ${card}`}
            style={{ animationDelay: "210ms" }}
          >
            <div className="flex items-center gap-1 text-[14px] text-neutral-700">
              日均 Tokens
              <InfoTip text="日均 Tokens = Token 合计 ÷ 区间天数" />
            </div>
            <div className="mt-2 text-[30px] font-bold leading-none tabular-nums text-content-emphasis">
              {calls > 0 ? fmtNumber(Math.round(totalTokens / spanDays)) : "0"}
              <span className="ml-1.5 text-[13px] font-normal text-neutral-400">Token</span>
            </div>
          </div>
        </div>

        {/* 筛选行（卡片下方，同济同款布局） */}
        <div className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-3">
          <SelectFilter
            label="时间范围"
            paramKey="range"
            value={range}
            options={RANGES}
            baseParams={keepParams({ range: undefined })}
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
        <div className="mb-4 grid gap-4 lg:grid-cols-[1.6fr_1fr]">
          {/* Token 趋势（统计口径下拉在标题行，同济同款） */}
          <div className={`px-6 py-5 ${card}`}>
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
              <span className="ml-auto text-[13px] text-neutral-400">
                按{byWeek ? "周" : "天"}
                {metricSplit ? " · 分功能" : " · 总量"}
              </span>
            </div>
            <div className="mb-2 mt-4 flex items-baseline gap-1.5">
              <span className="text-[30px] font-bold leading-none tabular-nums text-content-emphasis">
                {metricKind === "duration"
                  ? calls > 0
                    ? (avgMs / 1000).toFixed(1)
                    : "0"
                  : metricKind === "calls"
                    ? fmtNumber(calls)
                    : fmtNumber(totalTokens)}
              </span>
              <span className="text-[13px] text-neutral-400">
                {metricUnitY} 区间合计
              </span>
            </div>
            {rows.length > 0 ? (
              <div className="mb-1 text-[12px] text-neutral-400">{metricUnitY}</div>
            ) : null}
            {rows.length === 0 ? (
              <>
                <svg viewBox={`0 0 ${TREND_W} ${TREND_H}`} className="w-full">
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
                    y1={TREND_H - TREND_PAD.b}
                    y2={TREND_H - TREND_PAD.b}
                    stroke="#e5e5e5"
                    strokeWidth="1"
                  />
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
                        {bucketLabel(i)}
                      </text>
                    );
                  })}
                </svg>
                <div className="text-[13px] text-neutral-500">当前筛选范围暂无数据</div>
              </>
            ) : (
              <TrendChart
                labels={trendLabels}
                series={trendSeries}
                max={bucketMax}
                split={metricSplit}
                unit={metricUnitY}
              />
            )}
            {metricSplit && activeFeatures.length > 0 && rows.length > 0 ? (
              <div className="mt-2 flex flex-wrap items-center gap-3">
                {activeFeatures.map((f) => (
                  <span key={f} className="flex items-center gap-1.5 text-[12px] text-neutral-500">
                    <span
                      className="size-2 rounded-full"
                      style={{ backgroundColor: aiFeatureColor(f) }}
                    />
                    {AI_FEATURE_LABELS[f] ?? f}
                  </span>
                ))}
              </div>
            ) : null}
          </div>

          {/* 功能占比（同济同款：右上「Token」，空态两行；与趋势卡同网格行等高，
              内容纵向 flex——环图在剩余空间居中、图例贴底，避免余白全堆在卡片底部） */}
          <div className={`flex flex-col px-6 py-5 ${card}`}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-[17px] font-bold text-content-emphasis" style={TITLE_FONT}>
                功能占比
              </span>
              <span className="text-[13px] text-neutral-400">Token</span>
            </div>
            {donutTotal > 0 ? (
              <>
                <div className="flex flex-1 items-center justify-center py-2">
                  <DonutChart items={donutItems} total={donutTotal} />
                </div>
                <div className="mt-3 flex flex-col gap-2 border-t border-border-subtle pt-3">
                  {donutData.map((f) => {
                    const v = f._sum.totalTokens ?? 0;
                    return (
                      <div key={f.feature} className="flex items-center gap-2 text-[13px]">
                        <span
                          className="size-2 shrink-0 rounded-full"
                          style={{ backgroundColor: aiFeatureColor(f.feature) }}
                        />
                        <span className="min-w-0 flex-1 truncate text-neutral-600">
                          {AI_FEATURE_LABELS[f.feature] ?? f.feature}
                        </span>
                        <span className="tabular-nums text-neutral-400">
                          {Math.round((v / donutTotal) * 100)}%
                        </span>
                        <span className="w-16 text-right tabular-nums text-neutral-500">
                          {fmtNumber(v)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </>
            ) : (
              <div className="pt-6">
                <div className="flex h-[170px] items-center justify-center rounded-full border-[18px] border-neutral-100 text-center text-[14px] font-semibold tabular-nums text-neutral-400">
                  <span className="-m-[18px]">0</span>
                </div>
                <p className="mt-4 border-t border-border-subtle pt-4 text-[13px] text-neutral-500">
                  本范围 Token 为 0，无可绘制的占比。
                </p>
                {splitAvailable ? (
                  <p className="mt-1.5 text-[13px] text-neutral-400">
                    输入 {fmtNumber(inTokens)} · 输出 {fmtNumber(outTokens)}
                  </p>
                ) : null}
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
