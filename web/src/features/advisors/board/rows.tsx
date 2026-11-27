"use client";

import { Tip } from "@/components/ui/tooltip";
import { useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { Check, Flag, FlagOff, Pencil, Trash2 } from "lucide-react";
import { Popover } from "@/components/ui/popover";
import {
  ADVISOR_STAGES,
  recruitingTone,
  stageBarClass,
  stagePillClass,
  staleDays,
  type AdvisorRow,
} from "@/lib/advisors";
import { STAGE_BAR, STAGE_TONE } from "@/lib/targets";
import { cn } from "@/lib/utils";

export function StageDots({ school, rows, tone }: { school: string; rows: AdvisorRow[]; tone: string }) {
  const counts = ADVISOR_STAGES.map((s) => ({
    key: s.key,
    n: rows.filter((r) => r.stage === s.key).length,
  })).filter((x) => x.n > 0);
  return (
    <Tip label={`${school} 共 ${rows.length} 位：${counts.map((c) => `${c.key} ${c.n}`).join(" · ")}`}>
      <span className="hidden items-center gap-1.5 md:flex">
        {counts.map((c) => (
          <span key={c.key} className="flex items-center gap-0.5 text-[10.5px] tabular-nums text-neutral-400">
            <span
              className={cn(
                "size-1.5 rounded-full",
                STAGE_BAR[ADVISOR_STAGES.find((s) => s.key === c.key)?.tone ?? "neutral"],
              )}
            />
            {c.n}
          </span>
        ))}
        {counts.length === 0 ? <span className={cn("size-1.5 rounded-full", STAGE_BAR[tone])} /> : null}
      </span>
    </Tip>
  );
}

/** 行内职称：原样展示（与编辑框一致），只有「（空）」这类占位脏值按空处理 */
function rowTitle(title: string): string {
  const t = title.trim();
  return !t || /^[（(]\s*空\s*[)）]$/.test(t) ? "" : t;
}

/** 一位导师：单行收敛（姓名 + 未分析角标 + 徽标 + 未回天数），点行开右侧对话栏 */
export function AdvisorLine({
  a,
  today,
  narrow,
  unanalyzed,
  onOpen,
  onEdit,
  onDelete,
  onStage,
  onMark,
}: {
  a: AdvisorRow;
  today: string;
  /** 对话面板打开（窄列）：隐藏次要列，只留名字 + 未回天数 */
  narrow?: boolean;
  /** 未分析来信数（父级已合并乐观清零状态） */
  unanalyzed: number;
  onOpen: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onStage: (next: string) => void;
  /** 点旗帜：整组标记为已人工分析 */
  onMark: () => void;
}) {
  const stale = staleDays(a, today);

  return (
    <div
      onClick={onOpen}
      className="group/row relative flex cursor-pointer items-center gap-2.5 border-t border-neutral-100 px-4 py-2 pl-[42px] transition-colors hover:bg-neutral-50/80"
    >
      {/* 行首圆点 = 老师意向的阶段色，与右侧 pill 同色 */}
      <Tip label={a.stage}>
        <span className={cn("size-1.5 shrink-0 rounded-full", stageBarClass(a.stage))} />
      </Tip>
      {/* 名字固定宽度，后面各列才逐行对齐 */}
      <Tip label={a.name}>
        <span className="w-[48px] shrink-0 truncate text-[13.5px] font-medium text-content-emphasis">{a.name}</span>
      </Tip>
      {/* 职称 + 招生：紧挨名字的标签组，定宽槽让后面的状态列逐行对齐 */}
      {!narrow ? (
        <span className="flex w-[160px] shrink-0 items-center gap-2">
          {rowTitle(a.title) ? (
            <Tip label={a.title}>
              <span className="min-w-0 flex-1 truncate text-[11.5px] leading-none text-neutral-400">
                {rowTitle(a.title)}
              </span>
            </Tip>
          ) : null}
          {a.recruiting && a.recruiting !== "名额未知" ? (
            <span
              className={cn(
                "shrink-0 truncate rounded border px-1 py-px text-[10.5px]",
                STAGE_TONE[recruitingTone(a.recruiting)],
              )}
            >
              {a.recruiting}
            </span>
          ) : null}
        </span>
      ) : null}
      {/* 未分析角标与未回天数同列；整列（84px）以行宽中点为列中心，列内也居中——单个标签正好压在行中点 */}
      <span className="absolute left-1/2 top-1/2 flex w-[84px] -translate-x-1/2 -translate-y-1/2 items-center justify-center gap-1.5">
        {unanalyzed > 0 ? (
          <Tip label={`${unanalyzed} 封未分析来信`}>
            <span className="flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-[#fa5151] px-1 text-[10px] font-semibold leading-none tabular-nums text-white shadow-[0_1px_3px_rgba(250,81,81,0.45)]">
              {unanalyzed > 99 ? "99+" : unanalyzed}
            </span>
          </Tip>
        ) : null}
        {stale !== null ? (
          <Tip label={`${stale} 天未回`}>
            <span className="shrink-0 rounded bg-amber-50 px-1 py-px text-[10.5px] tabular-nums text-amber-700">
              {stale} 天未回
            </span>
          </Tip>
        ) : null}
      </span>

      {/* 老师意向：右缘固定列，每行落在同一位置 */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="ml-auto flex w-[64px] shrink-0 flex-col items-center gap-0.5"
      >
        <span className="text-[9px] leading-none text-neutral-400">老师意向</span>
        <Popover
          summary={
            <span
              className={cn(
                "shrink-0 rounded-md border px-1.5 py-0.5 text-[11px] transition-opacity hover:opacity-80",
                stagePillClass(a.stage),
              )}
            >
              {a.stage}
            </span>
          }
          summaryClass="shrink-0"
          title="改意向"
        >
          {(close) => (
            <div className="flex w-[168px] flex-col">
              {ADVISOR_STAGES.map((s) => (
                <button
                  key={s.key}
                  onClick={(e) => {
                    e.stopPropagation();
                    close();
                    onStage(s.key);
                  }}
                  className="flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12px] text-neutral-700 transition-colors hover:bg-neutral-100"
                >
                  <span className={cn("size-1.5 rounded-full", stageBarClass(s.key))} />
                  <span className="flex-1">{s.key}</span>
                  {a.stage === s.key ? <Check size={12} className="text-neutral-400" /> : null}
                </button>
              ))}
              <span className="mt-1 border-t border-neutral-100 px-2 pb-1 pt-1.5 text-[10px] leading-4 text-neutral-400">
                改进度会把最近跟进记为今天
              </span>
            </div>
          )}
        </Popover>
      </div>

      {/* 操作钮常显（旗帜 / 编辑 / 删除）；窄列时隐藏：行宽放不下，编辑走右侧面板 */}
      <div className={cn("shrink-0 items-center gap-0.5", narrow ? "hidden" : "flex")}>
        {/* 旗帜：点击整组标记为已人工分析；没有未分析来信时占位隐藏（保证各行动作区等宽） */}
        <Tip
          label={
            unanalyzed > 0
              ? `标记为已分析（${unanalyzed} 封未分析来信）`
              : a.analyzed > 0
                ? `恢复为未分析（${a.analyzed} 封已分析来信）`
                : "没有来信"
          }
        >
          <button
            onClick={(e) => {
              e.stopPropagation();
              onMark();
            }}
            disabled={unanalyzed === 0 && a.analyzed === 0}
            className={cn(
              "flex size-7 items-center justify-center rounded-md transition-colors",
              unanalyzed > 0
                ? "text-neutral-400 hover:bg-amber-50 hover:text-amber-600"
                : "text-neutral-300 hover:bg-neutral-100 hover:text-neutral-600",
              unanalyzed === 0 && a.analyzed === 0 && "invisible",
            )}
          >
            {unanalyzed > 0 ? <Flag size={12} /> : <FlagOff size={12} />}
          </button>
        </Tip>
        <Tip label="编辑">
          <button
            onClick={(e) => {
              e.stopPropagation();
              onEdit();
            }}
            className="flex size-7 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-neutral-200/70 hover:text-neutral-800"
          >
            <Pencil size={12} />
          </button>
        </Tip>
        <Tip label="删除">
          <button
            onClick={(e) => {
              e.stopPropagation();
              onDelete();
            }}
            className="flex size-7 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-red-50 hover:text-red-600"
          >
            <Trash2 size={12} />
          </button>
        </Tip>
      </div>
    </div>
  );
}

/** 侧栏点学校时带过来的 ?s=，只做一次性展开定位 */
export function SchoolParam({ onPick }: { onPick: (name: string) => void }) {
  const value = useSearchParams().get("s") ?? "";
  useEffect(() => {
    if (value) onPick(value);
    // 只响应参数变化，onPick 每次渲染都是新函数，不能进依赖
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return null;
}
