import { prisma } from "@/lib/prisma";
import { sortByLibraryOrder } from "@/lib/materials";

/** 撰写邮件时从材料库选附件：列出全部文件，按材料库展示顺序（分类文件夹序 → 组内源行 sortOrder → 派生跟源行） */
export async function GET() {
  const materials = await prisma.material.findMany({
    select: { id: true, name: true, category: true, ext: true, size: true, kind: true, group: true, sortOrder: true },
  });
  return Response.json({ ok: true, files: sortByLibraryOrder(materials) });
}
