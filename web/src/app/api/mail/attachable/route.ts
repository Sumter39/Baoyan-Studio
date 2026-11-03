import { prisma } from "@/lib/prisma";

/** 撰写邮件时从材料库选附件：列出全部文件（按分类分组由前端处理） */
export async function GET() {
  const materials = await prisma.material.findMany({
    orderBy: [{ category: "asc" }, { id: "asc" }],
    select: { id: true, name: true, category: true, ext: true, size: true, kind: true },
  });
  return Response.json({ ok: true, files: materials });
}
