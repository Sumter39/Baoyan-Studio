import { AiEntryRedirect } from "@/features/ai/ai-position";

// redirect 页不参与 instant 预渲染校验（与其它 /ai 子页一致）
export const instant = false;

/** AI 中心已拆分为独立页面：/ai/model · /ai/assign · /ai/tools · /ai/prompts · /ai/stats · /ai/usage；进入时跳回上次所在子页 */
export default function AiCenterRedirect() {
  return <AiEntryRedirect />;
}
