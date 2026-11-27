import fs from "node:fs/promises";
import path from "node:path";

import { UPLOAD_ROOT } from "@/lib/files";
import { prisma } from "@/lib/prisma";
import { toStoredPath } from "@/lib/files/stored-path";

/** 给某个专业的某一项校别材料（或该专业的散件）上传文件 */
export async function POST(request: Request) {
  const fd = await request.formData().catch(() => null);
  if (!fd) return Response.json({ ok: false, error: "请求体解析失败" }, { status: 400 });

  const targetId = Number(fd.get("targetId") ?? 0);
  const rawMajorId = Number(fd.get("majorId") ?? 0);
  const docKey = String(fd.get("docKey") ?? "");
  const file = fd.get("file");
  if (!Number.isInteger(targetId) || targetId <= 0) {
    return Response.json({ ok: false, error: "targetId 非法" }, { status: 400 });
  }
  if (rawMajorId !== 0 && (!Number.isInteger(rawMajorId) || rawMajorId < 0)) {
    return Response.json({ ok: false, error: "majorId 非法" }, { status: 400 });
  }
  if (!(file instanceof File)) return Response.json({ ok: false, error: "缺少文件" }, { status: 400 });

  const majorId = rawMajorId || null;
  const target = await prisma.target.findUnique({ where: { id: targetId }, select: { id: true } });
  if (!target) return Response.json({ ok: false, error: "院校不存在" }, { status: 404 });
  if (majorId) {
    const major = await prisma.targetMajor.findFirst({
      where: { id: majorId, targetId },
      select: { id: true },
    });
    if (!major) return Response.json({ ok: false, error: "专业不属于该院校" }, { status: 400 });
  }

  const ext = (file.name.split(".").pop() ?? "").toLowerCase();
  // 与材料库同一套存储根目录（data/uploads，经 lib/files 的 UPLOAD_ROOT 派生）
  const dir = path.join(UPLOAD_ROOT, "targets", String(targetId));
  const safe = file.name.replace(/[\\/:*?"<>|]/g, "_").slice(0, 80);
  const stored = `${Date.now()}-${safe}`;
  const abs = path.join(dir, stored);
  const sortOrder =
    ((
      await prisma.targetFile.findFirst({
        where: { targetId, majorId, docKey },
        orderBy: { sortOrder: "desc" },
        select: { sortOrder: true },
      })
    )?.sortOrder ?? 0) + 1;

  try {
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(abs, Buffer.from(await file.arrayBuffer()));
    const row = await prisma.targetFile.create({
      data: {
        targetId,
        // null = 校级材料
        majorId,
        docKey,
        name: file.name,
        ext,
        size: file.size,
        storedPath: toStoredPath(abs),
        // 新附件追加到同组末尾
        sortOrder,
      },
    });
    return Response.json({ ok: true, id: row.id });
  } catch {
    await fs.rm(abs, { force: true }).catch(() => {});
    return Response.json({ ok: false, error: "附件保存失败" }, { status: 500 });
  }
}
