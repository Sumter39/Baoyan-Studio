import { redirect } from "next/navigation";

// redirect 页不参与 instant 预渲染校验（与其它 /ai 子页一致）
export const instant = false;

/** AI 中心已拆分为独立页面：/ai/model · /ai/prompts · /ai/usage */
export default function AiCenterRedirect() {
  redirect("/ai/model");
}
