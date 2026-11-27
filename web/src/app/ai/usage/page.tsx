import { connection } from "next/server";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { AI_FEATURE_LABELS, aiFeatureColor } from "@/lib/ai/usage";
import { DAY_MS, fmtNumber, pad2 } from "@/features/ai/format";
import { FEATURE_FILTERS, RANGES, normalizeRange, rangeDays } from "@/features/ai/stats/filters";
import { SelectFilter } from "@/features/ai/stats/select-filter";
import { SegmentedFilter } from "@/features/ai/stats/segmented-filter";

export const instant = false;

const fmtTime = (d: Date) =>
  `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
const fmtDur = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${ms}ms`);

type SortKey = "time_desc" | "time_asc" | "tokens_desc" | "tokens_asc";

export default async function AiUsagePage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string; feature?: string; sort?: string }>;
}) {
  await connection();
  const { range: rawRange, feature: rawFeature, sort: rawSort } = await searchParams;
  const range = normalizeRange(rawRange);
  const feature = rawFeature && rawFeature in AI_FEATURE_LABELS ? rawFeature : "";
  const sort: SortKey =
    rawSort === "time_asc" || rawSort === "tokens_desc" || rawSort === "tokens_asc"
      ? rawSort
      : "time_desc";

  const days = rangeDays(range);
  const now = new Date();
  const since = days ? new Date(now.getTime() - days * DAY_MS) : null;
  const where: { createdAt?: { gte: Date }; feature?: string } = {};
  if (since) where.createdAt = { gte: since };
  if (feature) where.feature = feature;

  const orderBy: Record<string, "asc" | "desc"> =
    sort === "time_asc"
      ? { createdAt: "asc" }
      : sort === "tokens_desc"
        ? { totalTokens: "desc" }
        : sort === "tokens_asc"
          ? { totalTokens: "asc" }
          : { createdAt: "desc" };

  const [count, recent] = await Promise.all([
    prisma.aiUsage.count({ where }),
    prisma.aiUsage.findMany({ where, orderBy, take: 100 }),
  ]);

  /** 切排序时保留其他筛选参数 */
  const sortHref = (key: SortKey) => {
    const params = new URLSearchParams();
    if (range !== "7d") params.set("range", range);
    if (feature) params.set("feature", feature);
    if (key !== "time_desc") params.set("sort", key);
    const qs = params.toString();
    return qs ? `?${qs}` : "/ai/usage";
  };
  /** 下拉筛选保留排序参数 */
  const filterBase = {
    range: range !== "7d" ? range : undefined,
    feature: feature || undefined,
    sort: sort !== "time_desc" ? sort : undefined,
  };

  return (
    <div className="flex w-full flex-col gap-4">
      {/* 筛选条（同济同款：白色圆角容器内一行） */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-[14px] border border-border-subtle bg-white px-6 py-4">
        <SegmentedFilter
          paramKey="range"
          value={range}
          options={RANGES}
          baseParams={{ ...filterBase, range: undefined }}
          label="时间范围"
        />
        <SelectFilter
          label="功能"
          paramKey="feature"
          value={feature}
          options={FEATURE_FILTERS}
          baseParams={{ ...filterBase, feature: undefined }}
        />
        <a
          href="/ai/usage"
          className="flex h-9 items-center rounded-lg border border-border-subtle bg-white px-4 text-[13.5px] text-neutral-700 transition-colors hover:border-neutral-300 hover:text-content-emphasis"
        >
          重置
        </a>
      </div>

      {/* 消耗记录表 */}
      <div className="overflow-hidden rounded-[14px] border border-border-subtle bg-white">
        <div className="flex items-baseline justify-between gap-3 px-6 pb-3 pt-5">
          <span className="text-[14px] font-semibold text-content-emphasis">消耗记录</span>
          <span className="text-[13px] text-neutral-400">共 {fmtNumber(count)} 条记录</span>
        </div>
        <table className="w-full text-[13.5px]">
          <thead>
            <tr className="border-y border-border-subtle bg-neutral-50 text-[13.5px] text-neutral-700">
              <th className="px-6 py-3 text-left font-medium">
                <Link
                  href={sortHref(sort === "time_asc" ? "time_desc" : "time_asc")}
                  scroll={false}
                  className="transition-colors hover:text-content-emphasis"
                >
                  时间{sort === "time_asc" ? " ↑" : sort === "time_desc" ? " ↓" : ""}
                </Link>
              </th>
              <th className="px-4 py-3 text-left font-medium">功能</th>
              <th className="px-4 py-3 text-left font-medium">模型</th>
              <th className="px-4 py-3 text-right font-medium">输入 Token</th>
              <th className="px-4 py-3 text-right font-medium">输出 Token</th>
              <th className="px-4 py-3 text-right font-medium">
                <Link
                  href={sortHref(sort === "tokens_desc" ? "tokens_asc" : "tokens_desc")}
                  scroll={false}
                  className="transition-colors hover:text-content-emphasis"
                >
                  Token 合计{sort === "tokens_desc" ? " ↓" : sort === "tokens_asc" ? " ↑" : ""}
                </Link>
              </th>
              <th className="px-6 py-3 text-right font-medium">耗时</th>
            </tr>
          </thead>
          <tbody>
            {recent.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-6 py-14 text-center">
                  <div className="flex flex-col items-center gap-3">
                    <svg width="52" height="52" viewBox="0 0 52 52" fill="none" aria-hidden>
                      <path
                        d="M8 20 L18 14 L34 14 L44 20 L44 40 L34 46 L18 46 L8 40 Z"
                        stroke="#d4d4d8"
                        strokeWidth="2"
                        strokeLinejoin="round"
                        fill="#fafafa"
                      />
                      <path
                        d="M8 20 L26 26 L44 20 M26 26 L26 46 M18 14 L26 20 L34 14"
                        stroke="#d4d4d8"
                        strokeWidth="2"
                        strokeLinejoin="round"
                        fill="none"
                      />
                    </svg>
                    <span className="text-[13px] text-neutral-500">该时段暂无消耗记录</span>
                  </div>
                </td>
              </tr>
            ) : (
              recent.map((r) => {
                const color = aiFeatureColor(r.feature);
                return (
                  <tr
                    key={r.id}
                    className="border-b border-border-subtle transition-colors last:border-b-0 hover:bg-neutral-50"
                  >
                    <td className="px-6 py-3 tabular-nums text-neutral-500">
                      {fmtTime(new Date(r.createdAt))}
                    </td>
                    <td className="px-4 py-3">
                      <span className="flex items-center gap-2">
                        <span
                          className="size-2 shrink-0 rounded-full"
                          style={{ backgroundColor: color }}
                        />
                        <span className="font-medium text-content-emphasis">
                          {AI_FEATURE_LABELS[r.feature] ?? r.feature}
                        </span>
                      </span>
                    </td>
                    <td className="px-4 py-3 text-neutral-600">{r.model.split("/").pop()}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-neutral-600">
                      {r.promptTokens > 0 ? fmtNumber(r.promptTokens) : "—"}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-neutral-600">
                      {r.completionTokens > 0 ? fmtNumber(r.completionTokens) : "—"}
                    </td>
                    <td className="px-4 py-3 text-right font-medium tabular-nums text-content-emphasis">
                      {fmtNumber(r.totalTokens)}
                    </td>
                    <td className="px-6 py-3 text-right tabular-nums text-neutral-500">
                      {fmtDur(r.durationMs)}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
        {count > recent.length ? (
          <div className="border-t border-border-subtle px-6 py-2.5 text-[12px] text-neutral-400">
            仅显示最近 {recent.length} 条
          </div>
        ) : null}
      </div>
    </div>
  );
}
