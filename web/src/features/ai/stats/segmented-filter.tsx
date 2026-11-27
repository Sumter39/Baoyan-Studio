"use client";

import { useRouter } from "next/navigation";
import { Segmented } from "@/components/ui/segmented";

/**
 * 时间范围分段筛选（与 SelectFilter 同一套 URL 跳转口径：服务端渲染，不依赖 useSearchParams）。
 * 选项自解释，不再额外挂「时间范围」文字标签。
 */
export function SegmentedFilter({
  paramKey,
  value,
  options,
  baseParams,
  label,
}: {
  paramKey: string;
  value: string;
  options: { key: string; label: string }[];
  /** 其他需要保留的查询参数 */
  baseParams: Record<string, string | undefined>;
  label: string;
}) {
  const router = useRouter();

  return (
    <Segmented
      size="md"
      label={label}
      value={value}
      items={options.map((o) => ({ key: o.key, label: o.label }))}
      onChange={(key) => {
        const params = new URLSearchParams();
        for (const [k, v] of Object.entries(baseParams)) {
          if (v) params.set(k, v);
        }
        if (key) params.set(paramKey, key);
        const qs = params.toString();
        router.push(qs ? `?${qs}` : "?", { scroll: false });
      }}
    />
  );
}