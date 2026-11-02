"use client";

import { useRouter } from "next/navigation";
import { Dropdown } from "@/components/ui/dropdown";

/**
 * 「标签 + 下拉」筛选：复用应用统一下拉框 ui/dropdown（白底圆角 + 悬浮面板），
 * onChange 拼 URL 跳转（服务端渲染，不依赖 useSearchParams，无需 Suspense）。
 * Dropdown 只收字符串选项，这里用 label 展示、label↔key 互转。
 */
export function SelectFilter({
  label,
  paramKey,
  value,
  options,
  baseParams,
}: {
  label: string;
  paramKey: string;
  value: string;
  options: { key: string; label: string }[];
  /** 其他需要保留的查询参数 */
  baseParams: Record<string, string | undefined>;
}) {
  const router = useRouter();
  const keyOf = new Map(options.map((o) => [o.label, o.key]));
  const labelOf = new Map(options.map((o) => [o.key, o.label]));
  const current = labelOf.get(value) ?? options[0]?.label ?? "";

  return (
    <label className="flex items-center gap-2 text-[12.5px] text-neutral-500">
      {label}
      <div className="w-40">
        <Dropdown
          value={current}
          placeholder={label}
          options={options.map((o) => o.label)}
          onChange={(lbl) => {
            const params = new URLSearchParams();
            for (const [k, v] of Object.entries(baseParams)) {
              if (v) params.set(k, v);
            }
            const key = keyOf.get(lbl);
            if (key) params.set(paramKey, key);
            const qs = params.toString();
            router.push(qs ? `?${qs}` : "?", { scroll: false });
          }}
        />
      </div>
    </label>
  );
}
