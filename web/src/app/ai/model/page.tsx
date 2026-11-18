import { connection } from "next/server";
import { ModelManager } from "@/features/ai/model-manager";

export const instant = false;

export default async function AiModelPage() {
  await connection();

  return (
    <div className="mx-auto flex w-full max-w-screen-lg flex-col gap-8">
      <ModelManager />
    </div>
  );
}
