import { connection } from "next/server";
import { prisma } from "@/lib/prisma";
import { FOLDERS, folderOf, groupCounts } from "@/lib/folders";
import { FolderMemory, FolderView } from "@/components/folder-view";
import type { FileRow } from "@/components/folder-file-group";

export const instant = false;

export default async function MaterialsPage({
  searchParams,
}: {
  searchParams: Promise<{ open?: string }>;
}) {
  // 读本地数据库、依赖「今天」计算：按请求渲染
  await connection();
  const { open } = await searchParams;
  const folder = FOLDERS.find((f) => f.key === open);
  // 未指定文件夹时交给客户端位置记忆恢复（localStorage 在 RSC 侧不可读）
  if (!folder) return <FolderMemory />;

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
