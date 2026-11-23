import fs from "node:fs/promises";
import path from "node:path";

import { NextResponse } from "next/server";
import { dataProfile } from "@/lib/data-profile";
import { prisma } from "@/lib/prisma";

const MAX_SIZE = 10 * 1024 * 1024;
const FIGURE_EXTS = new Set(["png", "jpg", "jpeg", "webp", "gif", "svg"]);

const sanitizeDiskName = (name: string) =>
  name.replace(/[\\/:*?"<>|]/g, "_").trim().slice(0, 80) || "image";

/** 编辑正文时上传插图：文件名即 MD 里的引用键 */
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
  const file = [form.get("file"), ...form.getAll("files")].find((f): f is File => f instanceof File);
  if (!file) {
    return NextResponse.json({ ok: false, error: "没有收到图片" }, { status: 400 });
  }
  const ext = (/\.([a-z0-9]+)$/i.exec(file.name)?.[1] ?? "").toLowerCase();
  if (!FIGURE_EXTS.has(ext)) {
    return NextResponse.json({ ok: false, error: "只支持 PNG / JPG / WebP / GIF / SVG" }, { status: 400 });
  }
  if (file.size > MAX_SIZE) {
    return NextResponse.json({ ok: false, error: "图片超过 10MB" }, { status: 413 });
  }

  try {
    const buf = Buffer.from(await file.arrayBuffer());
    const dir = path.join(dataProfile.uploadRoot, "learn", String(courseId));
    await fs.mkdir(dir, { recursive: true });
    // 同名插图会让预览串图、保存清理也没法精确：编辑器上传的重名图自动改成 image-2.png
    const taken = new Set(
      (
        await prisma.learnFile.findMany({
          where: { courseId, kind: "figure" },
          select: { name: true },
        })
      ).map((r) => r.name.toLowerCase()),
    );
    let name = file.name.split(/[\\/]/).pop() ?? file.name;
    if (taken.has(name.toLowerCase())) {
      const dot = name.lastIndexOf(".");
      const base = dot > 0 ? name.slice(0, dot) : name;
      const extPart = dot > 0 ? name.slice(dot) : "";
      let n = 2;
      while (taken.has(`${base}-${n}${extPart}`.toLowerCase())) n++;
      name = `${base}-${n}${extPart}`;
    }
    const diskName = `${Date.now()}_${sanitizeDiskName(name)}`;
    await fs.writeFile(path.join(dir, diskName), buf);
    const row = await prisma.learnFile.create({
      data: {
        courseId,
        name,
        ext,
        size: buf.length,
        storedPath: `learn/${courseId}/${diskName}`,
        kind: "figure",
      },
    });
    return NextResponse.json({
      ok: true,
      file: { id: row.id, name: row.name, ext: row.ext, size: row.size },
    });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "上传失败" },
      { status: 500 },
    );
  }
}
