import { AssignManager } from "@/features/ai/assign-manager";

export const instant = false;

export default function AiAssignPage() {
  // 数据全在客户端拉（指派动作即时生效，无需服务端预取）
  return <AssignManager />;
}
