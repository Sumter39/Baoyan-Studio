import { connection } from "next/server";
import { prisma } from "@/lib/prisma";
import { FOLDERS, folderOf, groupCounts } from "@/lib/files/folders";
import { FolderMemory, FolderView } from "@/features/materials/folder";
import type { FileRow } from "@/features/materials/folder/file-group";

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
  const files: FileRow[] = [];
  for (const m of materials) {
    if (folderOf(m.category)?.key !== folder.key) continue;
    files.push({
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

  return <FolderView folder={folder} files={files} />;
}
