import { agentRunConflict } from "@/lib/ai/agent/stream";
import { syncChapters } from "@/features/courses/chapter-sync";
import { diffMdBlocks, mdBlocks } from "@/features/courses/md-diff";
import { mdAt, loadAncestors, recordCourseVersion } from "@/features/courses/versions";
import { prisma } from "@/lib/prisma";
import { NextResponse } from "next/server";

/** 详情面板的未变块折叠：连续 ctx 块超过 4 时保留首尾各 2 块，中间收成一条提示 */
function collapseCtx(blocks: { type: "add" | "del" | "ctx"; text: string }[]): { type: "add" | "del" | "ctx"; text: string }[] {
  const out: { type: "add" | "del" | "ctx"; text: string }[] = [];
  let run: { type: "add" | "del" | "ctx"; text: string }[] = [];
  const flush = () => {
    if (!run.length) return;
    if (run.length <= 4) {
      out.push(...run);
    } else {
      out.push(...run.slice(0, 2));
      out.push({ type: "ctx", text: `……（${run.length - 4} 块未变）……` });
      out.push(...run.slice(-2));
    }
    run = [];
  };
  for (const b of blocks) {
    if (b.type === "ctx") run.push(b);
    else {
      flush();
      out.push(b);
    }
  }
  flush();
  return out;
}

/** GET ?courseId=：课程版本链元数据（升序，不含正文）；GET ?versionId=：该版相对父版的块级 diff；POST：整篇恢复到某版（记 restore 版）。 */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const versionId = Number(params.get("versionId") ?? 0);
  if (Number.isInteger(versionId) && versionId) {
    const target = await prisma.learnCourseVersion.findUnique({ where: { id: versionId }, select: { courseId: true, parentId: true } });
    if (!target) return NextResponse.json({ ok: false, error: "版本不存在" }, { status: 404 });
    const nodeMd = mdAt(await loadAncestors(prisma, target.courseId, versionId));
    const parentMd = target.parentId ? mdAt(await loadAncestors(prisma, target.courseId, target.parentId)) : null;
    const blocks = parentMd
      ? diffMdBlocks(parentMd, nodeMd)
      : mdBlocks(nodeMd).map((text) => ({ type: "ctx" as const, text }));
    return NextResponse.json({ ok: true, blocks: collapseCtx(blocks), md: nodeMd }, { headers: { "Cache-Control": "no-store" } });
  }

  const courseId = Number(params.get("courseId") ?? 0) || 0;
  if (!Number.isInteger(courseId) || !courseId) {
    return NextResponse.json({ ok: false, error: "参数缺失" }, { status: 400 });
  }
  const rows = (
    await prisma.learnCourseVersion.findMany({
      where: { courseId },
      orderBy: { id: "asc" },
      select: { id: true, parentId: true, action: true, chapterHint: true, words: true, additions: true, deletions: true, messageId: true, createdAt: true },
    })
  ).filter((v) => v.action !== "init" || v.words > 0);
  // 指令解析：generate 版挂的助手消息 → 同线程里它前面的那条用户消息
  const assistantIds = rows.map((r) => r.messageId).filter((id): id is number => id != null);
  const assistantRows = assistantIds.length
    ? await prisma.learnChatMessage.findMany({ where: { id: { in: assistantIds } }, select: { id: true, threadId: true } })
    : [];
  const promptById = new Map<number, string | null>();
  for (const a of assistantRows) {
    if (a.threadId == null) continue;
    const user = await prisma.learnChatMessage.findFirst({
      where: { threadId: a.threadId, role: "user", id: { lt: a.id } },
      orderBy: { id: "desc" },
      select: { content: true },
    });
    promptById.set(a.id, user?.content ?? null);
  }
  return NextResponse.json(
    {
      ok: true,
      headId: rows.length ? rows[rows.length - 1].id : null,
      versions: rows.map((v) => ({
        id: v.id,
        parentId: v.parentId,
        at: v.createdAt.toISOString(),
        action: v.action,
        chapterHint: v.chapterHint,
        words: v.words,
        additions: v.additions,
        deletions: v.deletions,
        messageId: v.messageId,
        prompt: v.messageId != null ? promptById.get(v.messageId) ?? null : null,
      })),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { versionId?: number } | null;
  const versionId = Number(body?.versionId);
  if (!Number.isInteger(versionId) || !versionId) {
    return NextResponse.json({ ok: false, error: "参数缺失" }, { status: 400 });
  }
  const target = await prisma.learnCourseVersion.findUnique({
    where: { id: versionId },
    select: { id: true, courseId: true },
  });
  if (!target) return NextResponse.json({ ok: false, error: "版本不存在" }, { status: 404 });
  // 恢复期间不允许有运行中的生成（同课任一章的生成都会改 md）
  const chapterIds = await prisma.learnChapter.findMany({ where: { courseId: target.courseId }, select: { id: true } });
  for (const c of chapterIds) {
    const conflict = agentRunConflict(`course:${c.id}`);
    if (conflict) return conflict;
  }
  const course = await prisma.learnCourse.findUnique({ where: { id: target.courseId }, select: { md: true } });
  if (!course) return NextResponse.json({ ok: false, error: "课程不存在" }, { status: 404 });
  const targetMd = mdAt(await loadAncestors(prisma, target.courseId, versionId));
  if (targetMd === course.md) {
    return NextResponse.json({ ok: true, changed: false });
  }

  // MD 是唯一事实源：整篇回到该版并按标题同步章节行，同事务记 restore 版
  await prisma.$transaction(async (tx) => {
    await syncChapters(tx, target.courseId, targetMd);
    await tx.learnCourse.update({ where: { id: target.courseId }, data: { md: targetMd } });
    await recordCourseVersion(tx, {
      courseId: target.courseId,
      prevMd: course.md,
      nextMd: targetMd,
      action: "restore",
    });
  });
  const chapters = await prisma.learnChapter.findMany({
    where: { courseId: target.courseId },
    orderBy: { order: "asc" },
    select: { id: true, title: true, content: true },
  });
  return NextResponse.json({ ok: true, changed: true, md: targetMd, chapters });
}
