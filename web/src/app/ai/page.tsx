import { redirect } from "next/navigation";

/** AI 中心已拆分为独立页面：/ai/model · /ai/prompts · /ai/usage */
export default function AiCenterRedirect() {
  redirect("/ai/model");
}
