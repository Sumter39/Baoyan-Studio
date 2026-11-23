import fs from "node:fs/promises";
import path from "node:path";

import { NextResponse } from "next/server";
import { dataProfile } from "@/lib/data-profile";
import { prisma } from "@/lib/prisma";

const MAX_SIZE = 100 * 1024 * 1024;
// 原始课件直接在前端打开，PDF 与两代 PowerPoint 格式都收
const COURSEWARE_EXTS = new Set([
  "pdf",
  "pptx",
  "pptm",
  "ppsx",
  "potx",
  "ppsm",
  "potm",
  "pps",
  "ppt",
  "pot",
]);

const sanitizeDiskName = (name: string) =>
  name.replace(/[\\/:*?"<>|]/g, "_").trim().slice(0, 80) || "file";

/** 上传原始课件（PDF / PPTX），挂到课程下 */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const courseId = Number(id);
  if (!Number.isInteger(courseId)) {
    return NextResponse.json({ ok: false, error: "bad id" }, { status: 400 });
  }
  const course = await prisma.learnCourse.findUnique({ where: { id: courseId } });
  if (!course) {
    return NextResponse.json({ ok: false, error: "课程不存在" }, { status: 404 });
  }

  const form = await request.formData();
  const files = form.getAll("files").filter((f): f is File => f instanceof File);
  if (files.length === 0) {
    return NextResponse.json({ ok: false, error: "没有收到文件" }, { status: 400 });
  }

  const dir = path.join(dataProfile.uploadRoot, "learn", String(courseId));
  await fs.mkdir(dir, { recursive: true });

  const created: { id: number; name: string; ext: string }[] = [];
  const failed: { name: string; error: string }[] = [];
  for (const f of files) {
    const ext = (/\.([a-z0-9]+)$/i.exec(f.name)?.[1] ?? "").toLowerCase();
    try {
      if (!COURSEWARE_EXTS.has(ext)) throw new Error("只支持 PDF / PPT / PPTX");
      if (f.size > MAX_SIZE) throw new Error("超过 100MB");
      const buf = Buffer.from(await f.arrayBuffer());
      const diskName = `${Date.now()}_${sanitizeDiskName(f.name)}`;
      await fs.writeFile(path.join(dir, diskName), buf);
      const row = await prisma.learnFile.create({
        data: {
          courseId,
          name: f.name,
          ext,
          size: buf.length,
          storedPath: `learn/${courseId}/${diskName}`,
          kind: "courseware",
        },
      });
      created.push({ id: row.id, name: row.name, ext: row.ext });
    } catch (e) {
      failed.push({ name: f.name, error: e instanceof Error ? e.message : "上传失败" });
    }
  }

  return NextResponse.json({ ok: created.length > 0, created, failed });
}
