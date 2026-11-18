import { connection } from "next/server";
import { ArchiveManager } from "@/features/ai/archive-manager";

export const instant = false;

export default async function AiArchivePage() {
  await connection();

  return (
    <div className="mx-auto flex w-full max-w-screen-lg flex-col gap-8">
      <ArchiveManager />
    </div>
  );
}
