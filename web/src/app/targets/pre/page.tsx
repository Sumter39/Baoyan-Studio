import { connection } from "next/server";
import { TargetChannelView } from "@/features/targets/target-channel-view";

export const instant = false;

export default async function PrePage() {
  // 视图内部读本地数据库并按当前时间排序：按请求渲染
  await connection();
  return <TargetChannelView channel="预推免" />;
}
