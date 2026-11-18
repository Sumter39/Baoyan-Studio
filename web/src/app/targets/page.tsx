import { connection } from "next/server";
import { TargetOverview } from "@/features/targets/target-overview";
import { loadTargets } from "@/features/targets/target-rows";

export const instant = false;

export default async function TargetsPage() {
  // 概览要算“距报名截止还有几天”，依赖当前时间，不能预先渲染
  await connection();
  return <TargetOverview targets={await loadTargets()} />;
}
