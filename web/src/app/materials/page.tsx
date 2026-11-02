import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { FOLDERS, folderOf, groupCounts } from "@/lib/folders";
import { FolderView } from "@/components/folder-view";
import type { FileRow } from "@/components/folder-view";

export const instant = false;

export default async function MaterialsPage({
  searchParams,
}: {
  searchParams: Promise<{ open?: string }>;
}) {
  const { open } = await searchParams;
  const folder = FOLDERS.find((f) => f.key === open);
  if (!folder) redirect(`/materials?open=${FOLDERS[0].key}`);

  const materials = await prisma.material.findMany({ orderBy: { id: "desc" } });
  const filesByFolder: Record<string, FileRow[]> = {};
  for (const m of materials) {
    const f = folderOf(m.category);
    if (!f) continue;
    (filesByFolder[f.key] ??= []).push({
      id: m.id,
      name: m.name,
      path: m.path,
      ext: m.ext,
      size: m.size,
      stored: Boolean(m.storedPath),
      group: m.group,
      kind: m.kind,
      pageNo: m.pageNo,
      hash: m.hash,
      stale: m.stale,
      sortOrder: m.sortOrder,
    });
  }

  return <FolderView folder={folder} files={filesByFolder[folder.key] ?? []} />;
}
