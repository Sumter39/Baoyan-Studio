import type { TargetRow } from "@/features/targets/target-rows";
import { TargetCalendar } from "@/features/targets/target-calendar";
import { TargetStats } from "@/features/targets/target-stats";

/**
 * 院校总览：申请日历 + 数据总览统计。
 * 页面标题在顶栏（与批次页一致），这里不再重复 h1。
 * 高度由 ContentShell 给定（flex-1 确定高度），不写死像素——页头改高矮时这里自动跟随。
 */
export function TargetOverview({ targets }: { targets: TargetRow[] }) {
  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      {/* 申请日历：每个专业的报名截止自动摆到月历上 */}
      <TargetCalendar targets={targets} />

      {/* 日历下方：申请漏斗 / 批次分布 / 学位构成 */}
      <TargetStats targets={targets} />
    </div>
  );
}
