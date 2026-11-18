import fs from "node:fs/promises";
import path from "node:path";

import { NextResponse } from "next/server";
import { resolveStored } from "@/lib/files/stored-path";
import { prisma } from "@/lib/prisma";

/** 删课：级联清章节 / 文件登记 / 对话记录，磁盘文件一并移除 */
export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const courseId = Number(id);
  if (!Number.isInteger(courseId)) {
    return NextResponse.json({ ok: false, error: "bad id" }, { status: 400 });
  }
  const files = await prisma.learnFile.findMany({ where: { courseId } });
  await prisma.learnCourse.delete({ where: { id: courseId } }).catch(() => null);
  for (const f of files) {
    const abs = resolveStored(f.storedPath);
    if (abs) await fs.rm(path.join(abs), { force: true }).catch(() => null);
  }
  return NextResponse.json({ ok: true });
}
