/**
 * AI 中心统计/明细两页共用的时间范围与功能筛选项定义。
 * 筛选 UI：时间范围是分段控件（segmented-filter.tsx），功能是下拉（select-filter.tsx），
 * 两者都只改 URL，由服务端渲染对应结果。
 */

import { AI_FEATURE_LABELS } from "@/lib/ai/usage";

type RangeKey = "7d" | "30d" | "all";

export const RANGES: { key: RangeKey; label: string }[] = [
  { key: "7d", label: "近 7 天" },
  { key: "30d", label: "近 30 天" },
  { key: "all", label: "全部" },
];

/** range 参数 → 天数（全部 = null） */
export function rangeDays(range: string | undefined): number | null {
  if (range === "30d") return 30;
  if (range === "all") return null;
  return 7;
}

export function normalizeRange(range: string | undefined): RangeKey {
  if (range === "30d" || range === "all") return range;
  return "7d";
}

/** 功能筛选项（全部 + 已登记的功能） */
export const FEATURE_FILTERS = [
  { key: "", label: "全部功能" },
  ...Object.entries(AI_FEATURE_LABELS).map(([key, label]) => ({ key, label })),
];
