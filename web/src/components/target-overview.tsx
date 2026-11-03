import type { TargetRow } from "@/lib/target-rows";
import { TargetCalendar } from "@/components/target-calendar";
import { TargetStats } from "@/components/target-stats";

/**
 * 院校总览：申请日历 + 数据总览统计。
 * 页面标题在顶栏（与批次页一致），这里不再重复 h1。
 */
export function TargetOverview({ targets }: { targets: TargetRow[] }) {
  return (
    <div className="flex h-[calc(100vh-142px)] flex-col gap-4">
      {/* 申请日历：每个专业的报名截止自动摆到月历上 */}
      <TargetCalendar targets={targets} />

      {/* 日历下方：申请漏斗 / 批次分布 / 学位构成 */}
      <TargetStats targets={targets} />
    </div>
  );
}
