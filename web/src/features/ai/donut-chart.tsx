"use client";

import { useRef, useState } from "react";
import { fmtNumber } from "@/features/ai/ai-format";

const DONUT_R = 52;
const DONUT_C = 2 * Math.PI * DONUT_R;

/** 服务端序列化好的环图数据 */
type DonutItemData = {
  key: string;
  label: string;
  color: string;
  v: number;
  inTok: number;
  outTok: number;
  count: number;
};

/**
 * 功能占比环图（同济 UsageDonut 对齐）：
 * - 段与段之间留白缝（背景透出 = 白描边效果）
 * - 悬停段加粗，环心由合计切换为该段明细（色点+名称 / 粗体数值 / Token·占比 / 调用与输入输出）；
 *   容器放不下跟随气泡（必压环心），所以用环心切换这一标准做法
 */
export default function DonutChart({ items, total }: { items: DonutItemData[]; total: number }) {
  const lastSeg = useRef<string | null>(null);
  const [tip, setTip] = useState<(DonutItemData & { pct: number }) | null>(null);

  const onMove = (e: React.MouseEvent) => {
    const seg = (e.target as Element).closest<SVGCircleElement>("[data-seg]");
    if (seg) {
      if (lastSeg.current !== seg.dataset.seg) {
        lastSeg.current = seg.dataset.seg!;
        setTip(JSON.parse(seg.dataset.seg!) as DonutItemData & { pct: number });
      }
    } else if (lastSeg.current) {
      lastSeg.current = null;
      setTip(null);
    }
  };

  let offset = 0;
  const segs = items.map((it) => {
    const frac = total > 0 ? it.v / total : 0;
    const dash = Math.max(0.5, frac * DONUT_C - 2);
    const o = offset;
    offset += frac * DONUT_C;
    return { ...it, dash, o, pct: Math.round(frac * 100) };
  });

  return (
    <div
      onMouseMove={onMove}
      onMouseLeave={() => {
        lastSeg.current = null;
        setTip(null);
      }}
    >
      <div className="relative mx-auto h-[170px] w-[170px]">
        <svg viewBox="0 0 140 140" className="chart-donut-in block h-full w-full">
          <g transform="rotate(-90 70 70)">
            {segs.map((s) => (
              <circle
                key={s.key}
                data-seg={JSON.stringify(s)}
                cx="70"
                cy="70"
                r={DONUT_R}
                fill="none"
                stroke={s.color}
                strokeWidth="18"
                strokeDasharray={`${s.dash} ${DONUT_C - s.dash}`}
                strokeDashoffset={-s.o}
                strokeLinecap={items.length === 1 ? "round" : "butt"}
                className="donut-seg cursor-default"
              />
            ))}
          </g>
        </svg>

        {/* 环心：默认合计，悬停段时换成该段明细 */}
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1 text-center">
          {tip ? (
            <>
              <span className="flex max-w-[104px] items-center gap-1 text-[11px] leading-none text-neutral-500">
                <span className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: tip.color }} />
                <span className="truncate">{tip.label}</span>
              </span>
              <span className="text-[17px] font-bold leading-none tabular-nums text-content-emphasis">
                {fmtNumber(tip.v)}
              </span>
              <span className="text-[10.5px] leading-none text-neutral-400">Token · {tip.pct}%</span>
              {tip.count > 0 ? (
                <span className="text-[10.5px] leading-none text-neutral-400">
                  调用 {fmtNumber(tip.count)} 次
                </span>
              ) : null}
              {tip.inTok + tip.outTok > 0 ? (
                <span className="max-w-[104px] truncate text-[10.5px] leading-none text-neutral-400">
                  输入 {fmtNumber(tip.inTok)} · 输出 {fmtNumber(tip.outTok)}
                </span>
              ) : null}
            </>
          ) : (
            <span className="text-[18px] font-bold leading-none tabular-nums text-content-emphasis">
              {fmtNumber(total)}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
