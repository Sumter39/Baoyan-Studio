import { connection } from "next/server";
import { ArchiveManager } from "@/features/ai/archive-manager";

export const instant = false;

export default async function AiArchivePage() {
  await connection();

  return <ArchiveManager />;
}
