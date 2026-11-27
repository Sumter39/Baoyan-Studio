"use client";

import { useState } from "react";
import { ChartLine } from "lucide-react";
import { cn } from "@/lib/utils";
import TrendChart from "./trend-chart";

type TrendSeriesData = {
  key: string;
  label: string;
  color: string;
  vals: number[];
};

/**
 * 趋势卡主体：头部大数字 + 折线图 + 可点选的系列图例。
 * 悬停某个桶时头部换成该桶（可见系列求和）的值，离开恢复区间合计；
 * 图例点掉系列后按剩余系列重新定域，小系列不至于被一个大头压平。
 */
export default function TrendBlock({
  labels,
  series,
  split,
  unit,
  totalText,
  empty,
}: {
  labels: string[];
  series: TrendSeriesData[];
  split: boolean;
  unit: string;
  totalText: string;
  empty: boolean;
}) {
  const [idx, setIdx] = useState<number | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  // 单系列时图例不渲染、也没有恢复入口，忽略残留的隐藏记录
  const visible = series.length > 1 ? series.filter((s) => !hidden.has(s.key)) : series;

  if (empty) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 py-14 text-center">
        <span className="flex size-10 items-center justify-center rounded-full bg-neutral-50 text-neutral-300">
          <ChartLine size={19} strokeWidth={1.6} />
        </span>
        <p className="text-[13px] text-neutral-500">当前筛选范围暂无数据</p>
        <p className="text-[12px] text-neutral-400">换个时间范围或功能试试</p>
      </div>
    );
  }

  const toggle = (key: string) =>
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const hoverText = (i: number) => {
    const v =
      visible.length === 1
        ? (visible[0].vals[i] ?? 0)
        : visible.reduce((a, s) => a + (s.vals[i] ?? 0), 0);
    return unit === "秒" ? v.toFixed(1) : v.toLocaleString("zh-CN");
  };

  return (
    <>
      <div className="mb-2 mt-4 flex items-baseline gap-1.5">
        <span className="text-[30px] font-bold leading-none tabular-nums text-content-emphasis" data-trend-headline>
          {idx !== null ? hoverText(idx) : totalText}
        </span>
        <span className="text-[13px] text-neutral-400" data-trend-unit>
          {idx !== null ? `${unit} / ${labels[idx]}` : `${unit} 区间合计`}
        </span>
      </div>
      <TrendChart
        labels={labels}
        visible={visible}
        split={split}
        unit={unit}
        onHoverIndex={setIdx}
      />
      {series.length > 1 ? (
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5">
          {series.map((s) => {
            const off = hidden.has(s.key);
            return (
              <button
                key={s.key}
                type="button"
                onClick={() => toggle(s.key)}
                aria-pressed={!off}
                data-trend-legend={s.key}
                data-hidden={off || undefined}
                className={cn(
                  "flex items-center gap-1.5 text-[12px] transition-colors duration-200",
                  off ? "text-neutral-300 hover:text-neutral-400" : "text-neutral-500 hover:text-neutral-700",
                )}
              >
                <span
                  className="size-2 rounded-full transition-colors duration-200"
                  style={{ backgroundColor: off ? "#d4d4d4" : s.color }}
                />
                {s.label}
              </button>
            );
          })}
        </div>
      ) : null}
    </>
  );
}