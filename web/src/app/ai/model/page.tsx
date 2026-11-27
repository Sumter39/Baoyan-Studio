import { connection } from "next/server";
import { ModelManager } from "@/features/ai/model-manager";

export const instant = false;

export default async function AiModelPage() {
  await connection();

  return <ModelManager />;
}
