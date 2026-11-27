import fs from "node:fs/promises";
import path from "node:path";

import { NextResponse } from "next/server";

import { listRuns } from "@/lib/ai/agent/runs";
import { purgeSessionAssets } from "@/lib/ai/session-attachments";
import { resolveStored } from "@/lib/files/stored-path";
import { prisma } from "@/lib/prisma";
import { syncChapters, type ChapterDiff } from "@/features/courses/chapter-sync";
import { figureRefs, parseChapters, parseMdTitle } from "@/features/courses/md";
import { recordCourseVersion, referencedFigureNames } from "@/features/courses/versions";

const MAX_SIZE = 50 * 1024 * 1024;

/**
 * 保存正文：MD 是唯一事实源，同事务重建 LearnChapter。
 * 标题顺序对齐的章保留 id（对话随之保留），删除的章由外键级联清对话。
 */
export async function PUT(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const courseId = Number(id);
  if (!Number.isInteger(courseId)) {
    return NextResponse.json({ ok: false, error: "bad id" }, { status: 400 });
  }
  const course = await prisma.learnCourse.findUnique({ where: { id: courseId } });
  if (!course) {
    return NextResponse.json({ ok: false, error: "课程不存在" }, { status: 404 });
  }

  const body = (await request.json().catch(() => null)) as { md?: unknown } | null;
  const md = typeof body?.md === "string" ? body.md : null;
  if (md == null) {
    return NextResponse.json({ ok: false, error: "缺少正文内容" }, { status: 400 });
  }
  if (Buffer.byteLength(md, "utf8") > MAX_SIZE) {
    return NextResponse.json({ ok: false, error: "正文超过 50MB" }, { status: 413 });
  }
  const chapters = parseChapters(md);
  if (chapters.length === 0) {
    return NextResponse.json({ ok: false, error: "至少需要一个 ## 章节" }, { status: 400 });
  }

  const name = ((parseMdTitle(md) ?? course.name).trim() || course.name).slice(0, 80);
  let diff: ChapterDiff | null = null;

  try {
    diff = await prisma.$transaction(async (tx) => {
      await tx.learnCourse.update({ where: { id: courseId }, data: { name, md } });
      // 整篇 MD 记一版（手动保存入版本链；链为空时，已有正文先补 upload 根，空正文则本次直接成为根）
      await recordCourseVersion(tx, { courseId, prevMd: course.md, nextMd: md, action: "save" });
      return syncChapters(tx, courseId, md);
    });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "保存失败" },
      { status: 500 },
    );
  }

  // 保存即定稿：正文没引用、历史版本也没引用过的插图整门课清一遍（登记 + 磁盘）。
  // 被任何一版引用过的图保留（恢复旧版时图要能跟回来），课件不受影响；
  // 清理失败不连坐保存，下次保存再清
  let removedFigures = 0;
  try {
    const refs = figureRefs(md);
    const history = await referencedFigureNames(prisma, courseId);
    const figures = await prisma.learnFile.findMany({
      where: { courseId, kind: "figure" },
      select: { id: true, name: true, storedPath: true },
    });
    const stale = figures.filter((f) => !refs.has(f.name.toLowerCase()) && !history.has(f.name.toLowerCase()));
    if (stale.length) {
      await prisma.learnFile.deleteMany({ where: { id: { in: stale.map((f) => f.id) } } });
      for (const f of stale) {
        const abs = resolveStored(f.storedPath);
        if (abs) await fs.rm(abs, { force: true }).catch(() => null);
      }
      removedFigures = stale.length;
    }
  } catch {
    // 忽略，保存照常返回
  }

  const saved = await prisma.learnChapter.findMany({
    where: { courseId },
    orderBy: { order: "asc" },
    select: { id: true, title: true, content: true },
  });
  return NextResponse.json({
    ok: true,
    name,
    chapters: saved,
    removedIds: diff?.removedIds ?? [],
    removedFigures,
    stats: { kept: diff?.kept ?? 0, created: diff?.created ?? 0, removed: diff?.removedIds.length ?? 0 },
  });
}

/**
 * 重命名与状态：置顶、存档只改标记位（整理动作显式保留原 updatedAt，内容时间不变，不改 MD、不动版本链）；
 * 重命名同步课程名与 MD 一级标题（内容变更，updatedAt 自然前移）。允许 name 与状态同时提交。
 */
export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const courseId = Number(id);
  if (!Number.isInteger(courseId)) {
    return NextResponse.json({ ok: false, error: "bad id" }, { status: 400 });
  }
  const body = (await request.json().catch(() => null)) as { name?: unknown; pinned?: unknown; archived?: unknown } | null;
  if (!body) {
    return NextResponse.json({ ok: false, error: "缺少参数" }, { status: 400 });
  }
  const hasName = typeof body.name === "string";
  const hasPinned = typeof body.pinned === "boolean";
  const hasArchived = typeof body.archived === "boolean";
  if (!hasName && !hasPinned && !hasArchived) {
    return NextResponse.json({ ok: false, error: "至少提供一个合法字段" }, { status: 400 });
  }
  const course = await prisma.learnCourse.findUnique({ where: { id: courseId } });
  if (!course) {
    return NextResponse.json({ ok: false, error: "课程不存在" }, { status: 404 });
  }

  const data: { name?: string; md?: string; pinned?: boolean; archivedAt?: Date | null; updatedAt?: Date } = {};
  if (hasName) {
    const name = (body.name as string).trim().slice(0, 80);
    if (!name || /[\r\n]/.test(name)) {
      return NextResponse.json({ ok: false, error: "请输入有效课程名" }, { status: 400 });
    }
    data.name = name;
    if (course.md.trim()) {
      data.md = /^#\s+/m.test(course.md) ? course.md.replace(/^#\s+.*$/m, `# ${name}`) : `# ${name}\n\n${course.md}`;
    }
  }
  if (hasPinned) data.pinned = body.pinned as boolean;
  if (hasArchived) data.archivedAt = (body.archived as boolean) ? new Date() : null;
  if (!hasName) data.updatedAt = course.updatedAt;

  const updated = await prisma.learnCourse.update({
    where: { id: courseId },
    data,
    select: { name: true, pinned: true, archivedAt: true },
  });
  return NextResponse.json({ ok: true, name: updated.name, pinned: updated.pinned, archived: updated.archivedAt != null });
}


/** 删课：级联清章节 / 文件登记 / 对话记录，磁盘文件与会话附件一并移除 */
export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const courseId = Number(id);
  if (!Number.isInteger(courseId)) {
    return NextResponse.json({ ok: false, error: "bad id" }, { status: 400 });
  }
  const course = await prisma.learnCourse.findUnique({
    where: { id: courseId },
    select: {
      files: { select: { storedPath: true } },
      chapters: { select: { id: true } },
      threads: { select: { attachments: true } },
    },
  });
  if (!course) return NextResponse.json({ ok: false, error: "课程不存在" }, { status: 404 });
  const chapterIds = new Set(course.chapters.map((chapter) => chapter.id));
  const running = listRuns().some((run) => {
    if (run.phase !== "running") return false;
    if (run.key === `course-review:${courseId}`) return true;
    return run.key.startsWith("course:") && chapterIds.has(Number(run.key.slice("course:".length)));
  });
  if (running) {
    return NextResponse.json({ ok: false, error: "课程正在生成或对话中，请先停止后再删除" }, { status: 409 });
  }

  await prisma.learnCourse.delete({ where: { id: courseId } });
  await Promise.all([
    ...course.files.map(async (file) => {
      const abs = resolveStored(file.storedPath);
      if (abs) await fs.rm(path.join(abs), { force: true }).catch(() => null);
    }),
    ...course.threads.map((thread) => purgeSessionAssets(thread.attachments)),
  ]);
  return NextResponse.json({ ok: true });
}
