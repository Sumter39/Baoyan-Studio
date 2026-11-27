import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";

import { dataProfile } from "@/lib/data-profile";
import { getRun } from "@/lib/ai/agent/runs";
import { COURSEWARE_EXTS } from "@/lib/courseware/ingest";
import { sanitizeDiskName, uniqueName } from "@/lib/files/unique-name";
import { resolveStored } from "@/lib/files/stored-path";
import { prisma } from "@/lib/prisma";
import { parseCourseFileMapping } from "@/features/courses/server/file-mapping";
import {
  applyCourseMd,
  mappingOwners,
  removeStoredFiles,
  staleMappingFigures,
  stripOwnedContent,
  type OwnerMap,
} from "@/features/courses/server/mapping-content";

const MAX_SIZE = 100 * 1024 * 1024;
const REJECT_HINT = "暂不支持该格式，请转存为 PDF / PPTX / DOCX / MD";

const extOf = (name: string) => (/\.([a-z0-9]+)$/i.exec(name)?.[1] ?? "").toLowerCase();
const sha256 = (buf: Buffer) => crypto.createHash("sha256").update(buf).digest("hex");

async function hashOfStored(storedPath: string): Promise<string | null> {
  const abs = resolveStored(storedPath);
  if (!abs) return null;
  try {
    return sha256(await fs.readFile(abs));
  } catch {
    return null;
  }
}

type CoursewareRow = { id: number; name: string; ext: string; size: number; storedPath: string; meta: unknown };

/**
 * 同名覆盖（一个事务内完成，新字节已在 .pending 里）：
 * 先按旧映射摘内容（引用计数保护：仍被其他课件持有的节保留）、清可清理的旧插图，
 * 再把文件行的 meta / generatedAt 清空、上传时间刷新为本次覆盖时间；提交成功后由调用方改名、删旧字节。
 */
async function overwriteCourseware(args: {
  courseId: number;
  owners: OwnerMap;
  old: CoursewareRow;
  buf: Buffer;
  ext: string;
  storedPath: string;
  now: Date;
}): Promise<void> {
  const prev = await prisma.learnCourse.findUnique({ where: { id: args.courseId } });
  if (!prev) throw new Error("课程不存在");
  const mapping = parseCourseFileMapping(args.old.meta);
  const nextMd = mapping ? stripOwnedContent(prev.md, mapping, args.owners, new Set([args.old.id])).md : prev.md;
  const stale = await prisma.$transaction(
    async (tx) => {
      await applyCourseMd(tx, { courseId: args.courseId, prevMd: prev.md, nextMd, chapterHint: `覆盖课件「${args.old.name}」` });
      // 课程正文的写锁已持有：这里读到的文件行不会被并发改，快照比对才有效
      const cur = await tx.learnFile.findUnique({ where: { id: args.old.id } });
      if (
        !cur ||
        cur.courseId !== args.courseId ||
        cur.kind !== "courseware" ||
        cur.storedPath !== args.old.storedPath ||
        cur.size !== args.old.size ||
        cur.ext !== args.old.ext ||
        JSON.stringify(cur.meta) !== JSON.stringify(args.old.meta)
      ) {
        throw new Error("课件在覆盖期间被删除或替换，请刷新后重试");
      }
      const stale = mapping ? await staleMappingFigures(tx, args.courseId, mapping.figures, nextMd) : [];
      if (stale.length) await tx.learnFile.deleteMany({ where: { id: { in: stale.map((s) => s.id) } } });
      await tx.learnFile.update({
        where: { id: args.old.id },
        data: { ext: args.ext, size: args.buf.length, storedPath: args.storedPath, meta: Prisma.DbNull, generatedAt: null, createdAt: args.now },
      });
      return stale;
    },
    { maxWait: 10_000, timeout: 20_000 },
  );
  await removeStoredFiles(stale);
}

/**
 * 补传课件（登记为课件行，点「生成」才解析）。同名处理：
 * - 字节相同 → 已存在：不入库、不覆盖、不删旧，进 exists；
 * - overwrite=1（前端询问后）→ 只作用于重名文件：事务里先摘旧内容再换字节，状态回未生成；多个同名行则整份拒绝；
 * - 否则并存：自动加 ` (2)` 后缀登记新行。非重名文件在任何选择下都正常上传；单文件失败不影响同批其他文件。
 * 新字节先写 `.pending`，数据库提交成功后改名（进程崩溃由启动恢复补齐）。
 */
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
  const active = getRun(`course-review:${courseId}`);
  if (active?.phase === "running") {
    return NextResponse.json({ ok: false, error: "该课程正在生成中，请先停止后再操作" }, { status: 409 });
  }

  const form = await request.formData();
  const overwrite = form.get("overwrite") === "1";
  const files = form.getAll("files").filter((f): f is File => f instanceof File);
  if (files.length === 0) {
    return NextResponse.json({ ok: false, error: "没有收到文件" }, { status: 400 });
  }

  const dir = path.join(dataProfile.uploadRoot, "learn", String(courseId));
  await fs.mkdir(dir, { recursive: true });
  const existing = await prisma.learnFile.findMany({
    where: { courseId, kind: "courseware" },
    select: { id: true, name: true, ext: true, size: true, storedPath: true, meta: true },
  });
  const owners = mappingOwners(existing);
  // 本批已占用的名字：同批重名文件依次拿到 (2)、(3)
  const taken = new Set(existing.map((r) => r.name.toLowerCase()));

  const created: { id: number; name: string; ext: string; uploadedAt: string }[] = [];
  const overwritten: { id: number; name: string; ext: string; uploadedAt: string }[] = [];
  const exists: { id: number; name: string }[] = [];
  const failed: { name: string; error: string }[] = [];
  let seq = 0;

  for (const f of files) {
    const name = f.name.split(/[\\/]/).pop() ?? f.name;
    const ext = extOf(name);
    try {
      if (!COURSEWARE_EXTS.has(ext)) throw new Error(ext ? `${ext.toUpperCase()} ${REJECT_HINT}` : REJECT_HINT);
      if (f.size > MAX_SIZE) throw new Error("超过 100MB");
      const buf = Buffer.from(await f.arrayBuffer());
      const dup = existing.filter((r) => r.name.toLowerCase() === name.toLowerCase());
      let same: CoursewareRow | null = null;
      for (const r of dup) {
        if (r.size === buf.length && (await hashOfStored(r.storedPath)) === sha256(buf)) {
          same = r;
          break;
        }
      }
      if (same) {
        exists.push({ id: same.id, name: same.name });
        continue;
      }
      let target: CoursewareRow | null = null;
      let finalName = name;
      if (dup.length) {
        if (!overwrite) finalName = uniqueName(name, taken);
        else if (dup.length > 1) throw new Error("存在多个同名课件，请先在课件管理中删除多余的同名课件");
        else target = dup[0];
      }
      const diskName = `${Date.now()}_${seq++}_${sanitizeDiskName(finalName)}`;
      const finalAbs = path.join(dir, diskName);
      const pendingAbs = `${finalAbs}.pending`;
      await fs.writeFile(pendingAbs, buf);
      const storedPath = `learn/${courseId}/${diskName}`;
      const now = new Date();
      try {
        if (target) {
          await overwriteCourseware({ courseId, owners, old: target, buf, ext, storedPath, now });
          overwritten.push({ id: target.id, name: target.name, ext, uploadedAt: now.toISOString() });
        } else {
          const row = await prisma.learnFile.create({
            data: { courseId, name: finalName, ext, size: buf.length, storedPath, kind: "courseware" },
          });
          created.push({ id: row.id, name: row.name, ext: row.ext, uploadedAt: row.createdAt.toISOString() });
          taken.add(finalName.toLowerCase());
        }
        await fs.rename(pendingAbs, finalAbs);
      } catch (e) {
        await fs.rm(pendingAbs, { force: true }).catch(() => null);
        throw e;
      }
      if (target) {
        const oldAbs = resolveStored(target.storedPath);
        if (oldAbs) await fs.rm(oldAbs, { force: true }).catch(() => null);
      }
    } catch (e) {
      failed.push({ name: f.name, error: e instanceof Error ? e.message : "上传失败" });
    }
  }

  return NextResponse.json({ ok: true, created, overwritten, exists, failed });
}
