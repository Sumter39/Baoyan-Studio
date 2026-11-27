import fs from "node:fs/promises";
import path from "node:path";

import { NextResponse } from "next/server";
import { getRun } from "@/lib/ai/agent/runs";
import { resolveStored } from "@/lib/files/stored-path";
import { prisma } from "@/lib/prisma";

const TYPES: Record<string, string> = {
  pdf: "application/pdf",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  pptm: "application/vnd.ms-powerpoint.presentation.macroEnabled.12",
  ppsx: "application/vnd.openxmlformats-officedocument.presentationml.slideshow",
  ppsm: "application/vnd.ms-powerpoint.slideshow.macroEnabled.12",
  potx: "application/vnd.openxmlformats-officedocument.presentationml.template",
  potm: "application/vnd.ms-powerpoint.presentationml.template.macroEnabled.12",
  ppt: "application/vnd.ms-powerpoint",
  pot: "application/vnd.ms-powerpoint",
  pps: "application/vnd.ms-powerpoint",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  bmp: "image/bmp",
  svg: "image/svg+xml",
  avif: "image/avif",
};

/** 课件 / 插图读取：正文 iframe、MD 插图都走这里 */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const row = await prisma.learnFile.findUnique({ where: { id: Number(id) } }).catch(() => null);
  if (!row?.storedPath) return new Response("not found", { status: 404 });
  const abs = resolveStored(row.storedPath);
  if (!abs) return new Response("forbidden", { status: 403 });
  try {
    const buf = await fs.readFile(abs);
    return new Response(new Uint8Array(buf), {
      headers: {
        "Content-Type": TYPES[row.ext] ?? "application/octet-stream",
        "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(row.name)}`,
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch {
    return new Response("gone", { status: 404 });
  }
}

/**
 * 删除课件 / 插图登记与磁盘文件：只删这一行和它的源文件——已生成的正文、章节、版本和被正文引用的插图都保留。
 * 数据库删除成功即视为已移除；磁盘删除失败只留下可清理的孤儿文件，不把已消失的行误报为删除失败。
 * 课件批量生成进行中返回 409。
 */
export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const row = await prisma.learnFile.findUnique({ where: { id: Number(id) } }).catch(() => null);
  if (!row) return NextResponse.json({ ok: false, error: "not found" }, { status: 404 });
  const active = getRun(`course-review:${row.courseId}`);
  if (active?.phase === "running") {
    return NextResponse.json({ ok: false, error: "该课件正在生成中，请先停止后再删除" }, { status: 409 });
  }

  await prisma.learnFile.delete({ where: { id: row.id } });
  const abs = resolveStored(row.storedPath);
  if (abs) await fs.rm(path.join(abs), { force: true }).catch(() => null);
  return NextResponse.json({ ok: true });
}
