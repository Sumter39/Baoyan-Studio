"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import { DonutRing } from "@/components/ui/donut-ring";
import { fmtNumber } from "@/features/ai/format";

/** 均耗时口径与消耗明细页一致 */
const fmtDur = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.round(ms)}ms`);

/** 服务端序列化好的环图数据 */
type DonutItemData = {
  key: string;
  label: string;
  color: string;
  v: number;
  inTok: number;
  outTok: number;
  count: number;
  durationMs: number;
};

/**
 * 功能占比环图：分段与入场/悬停动效在公共件 components/ui/donut-ring
 * （与课程练习题同一套，beUI donut-chart 口径）。
 * 环心只留数字（悬停滚动到该功能的值）；明细信息在图例，不在环心里堆小字。
 * 图例单行四列数值：次数 / 均耗时 / 占比 / Token，各占固定宽度右对齐。
 */
export default function DonutChart({ items, total }: { items: DonutItemData[]; total: number }) {
  const [tip, setTip] = useState<(DonutItemData & { pct: number }) | null>(null);

  const segs = items.map((it) => ({
    ...it,
    pct: total > 0 ? Math.round((it.v / total) * 100) : 0,
  }));

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-1 items-center justify-center py-2">
        <DonutRing
          items={segs.map((s) => ({ key: s.key, label: s.label, value: s.v, color: s.color }))}
          size={170}
          thickness={10}
          radius={78}
          gapDeg={2}
          cap="round"
          active={tip?.key ?? null}
          onActive={(key) => setTip(segs.find((s) => s.key === key) ?? null)}
          value={tip ? tip.v : total}
          format={fmtNumber}
          numberClassName="text-[18px] font-bold leading-none text-content-emphasis"
          label="功能占比环图"
        />
      </div>

      {/* 图例：悬停行与扇区共用一个 active 项；四个数值各占固定宽度、统一右对齐。
          本范围 0 调用的注册功能也列出来（灰显 0），不让人误以为整个功能没统计。 */}
      <div className="mt-3 flex flex-col gap-0.5 border-t border-border-subtle pt-3">
        {segs.map((it) => {
          const zero = it.v <= 0;
          const on = !zero && tip?.key === it.key;
          return (
            <div
              key={it.key}
              data-donut-legend
              data-empty={zero || undefined}
              onMouseEnter={zero ? undefined : () => setTip(it)}
              onMouseLeave={zero ? undefined : () => setTip(null)}
              className={cn(
                "rounded-lg py-0.5",
                zero ? "cursor-default" : "transition-colors duration-150",
                on ? "bg-neutral-50" : "bg-transparent",
                tip && !on && "opacity-50",
              )}
            >
              <div className="flex items-center gap-1.5 text-[13px]">
                <span
                  className={cn("size-2 shrink-0 rounded-full", zero && "opacity-40")}
                  style={{ backgroundColor: it.color }}
                />
                <span
                  className={cn(
                    "min-w-0 flex-1 truncate pl-0.5",
                    zero ? "text-neutral-400" : "text-neutral-600",
                  )}
                >
                  {it.label}
                </span>
                <span className="w-11 shrink-0 text-right text-[12px] tabular-nums text-neutral-400">
                  {fmtNumber(it.count)} 次
                </span>
                <span className="w-[58px] shrink-0 text-right text-[12px] tabular-nums text-neutral-400">
                  {it.count > 0 ? `${fmtDur(it.durationMs / it.count)}/次` : "—"}
                </span>
                <span className="w-8 shrink-0 text-right text-[12px] tabular-nums text-neutral-400">
                  {it.pct}%
                </span>
                <span className="w-16 shrink-0 text-right text-[12px] tabular-nums text-neutral-500">
                  {fmtNumber(it.v)}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}