"use client";

import { useRef, useState } from "react";
import { useFollowTip } from "@/features/ai/use-follow-tip";

/** 服务端序列化好的格子：d=「M月D日」 t=token 格式串 c=次数 bg=底色 ring/glow=悬停特效色 */
type HeatCellData = {
  d: string;
  t: string;
  c: number;
  bg: string;
  ring: string;
  glow: string;
};

const WEEKDAYS = ["一", "二", "三", "四", "五", "六", "日"];

/**
 * 全年日历热力图（Token 活动）。
 * tooltip 为单个浮动元素，鼠标跟随 + 位置过渡（echarts 同款平滑滑动），不逐格挂气泡。
 */
export default function HeatCalendar({ columns }: { columns: (HeatCellData | null)[][] }) {
  const { wrapRef, tipRef, show: showTip, hide } = useFollowTip();
  const lastCell = useRef<HTMLElement | null>(null);
  const [tip, setTip] = useState<HeatCellData | null>(null);

  const onMove = (e: React.MouseEvent) => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const rect = wrap.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const cell = (e.target as HTMLElement).closest<HTMLElement>("[data-cell]");
    if (cell) {
      const first = lastCell.current !== cell;
      lastCell.current = cell;
      if (first) {
        const data = JSON.parse(cell.dataset.cell!) as HeatCellData;
        setTip(data);
      }
      showTip(x, y, first);
    }
  };

  const onLeave = () => {
    hide();
    lastCell.current = null;
  };

  return (
    <div className="flex gap-2">
      {/* 星期标签列：行距 = 格 13px + 间隙 4px，一到日全标 */}
      <div className="flex w-5 shrink-0 flex-col gap-[4px] pt-[17px]">
        {WEEKDAYS.map((d) => (
          <span key={d} className="h-[13px] text-[10px] leading-[13px] text-neutral-400">
            {d}
          </span>
        ))}
      </div>
      <div
        ref={wrapRef}
        className="relative min-w-0 flex-1"
        onMouseMove={onMove}
        onMouseLeave={onLeave}
      >
        <div className="mb-1.5 flex gap-[4px]">
          {columns.map((col, ci) => {
            const first = col.find(Boolean);
            const prev = ci > 0 ? columns[ci - 1].find(Boolean) : null;
            const show =
              first && (!prev || Number(prev.d.split("月")[0]) !== Number(first.d.split("月")[0]));
            return (
              <span
                key={ci}
                className="min-w-0 flex-1 whitespace-nowrap text-[11px] leading-none text-neutral-500"
              >
                {show ? `${first.d.split("月")[0]}月` : ""}
              </span>
            );
          })}
        </div>
        <div className="flex gap-[4px]">
          {columns.map((col, ci) => (
            <div key={ci} className="flex min-w-0 flex-1 flex-col gap-[4px]">
              {col.map((c, ri) =>
                !c ? (
                  <span key={ri} className="h-[13px]" />
                ) : (
                  <span
                    key={ri}
                    data-cell={JSON.stringify(c)}
                    className="heat-cell h-[13px] cursor-default rounded-[3px]"
                    style={
                      {
                        backgroundColor: c.bg,
                        "--cell-ring": c.ring,
                        "--cell-glow": c.glow,
                      } as React.CSSProperties
                    }
                  />
                ),
              )}
            </div>
          ))}
        </div>

        {/* 浮动 tooltip：跟随鼠标，位置过渡 echarts 同款 */}
        <div
          ref={tipRef}
          className="heat-tip pointer-events-none absolute left-0 top-0 z-50 whitespace-nowrap rounded-lg bg-white px-3.5 py-2.5 text-[14px] leading-none text-neutral-800 opacity-0 shadow-[0_6px_16px_rgba(0,0,0,0.08),0_3px_6px_-4px_rgba(0,0,0,0.12),0_9px_28px_8px_rgba(0,0,0,0.05)]"
        >
          {tip ? (
            <>
              {tip.d}{" "}
              <span className="font-bold tabular-nums">{tip.t}</span> token /{" "}
              <span className="font-bold tabular-nums">{tip.c}</span> 次
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
