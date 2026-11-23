import { prisma } from "@/lib/prisma";
import { NextResponse } from "next/server";
import { parseAttachments, purgeSessionAssets, toView } from "@/lib/ai/session-attachments";

/** 历史对话（左栏）数据：GET 列线程（轮数 = 用户消息数，附会话附件栏数据），POST 新开对话，
 *  DELETE 删线程（级联消息，chat-tmp 资产连带删）。 */
export async function GET(request: Request) {
  const courseId = Number(new URL(request.url).searchParams.get("courseId") ?? 0) || 0;
  if (!Number.isInteger(courseId) || !courseId) {
    return NextResponse.json({ ok: false, error: "参数缺失" }, { status: 400 });
  }
  const rows = await prisma.learnChatThread.findMany({
    where: { courseId },
    orderBy: { updatedAt: "desc" },
    select: { id: true, chapterId: true, title: true, attachments: true, updatedAt: true },
  });
  const counts = await prisma.learnChatMessage.groupBy({
    by: ["threadId"],
    where: { courseId, role: "user", threadId: { not: null } },
    _count: { _all: true },
  });
  const roundsByThread = new Map(counts.filter((c) => c.threadId != null).map((c) => [c.threadId as number, c._count._all]));
  return NextResponse.json(
    {
      ok: true,
      threads: rows.map((t) => ({
        id: t.id,
        chapterId: t.chapterId,
        title: t.title,
        at: t.updatedAt.toISOString(),
        rounds: roundsByThread.get(t.id) ?? 0,
        attachments: toView(parseAttachments(t.attachments)),
      })),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { chapterId?: number } | null;
  const chapterId = Number(body?.chapterId);
  if (!Number.isInteger(chapterId)) {
    return NextResponse.json({ ok: false, error: "参数缺失" }, { status: 400 });
  }
  const chapter = await prisma.learnChapter.findUnique({ where: { id: chapterId }, select: { id: true, courseId: true } });
  if (!chapter) return NextResponse.json({ ok: false, error: "章节不存在" }, { status: 404 });
  const thread = await prisma.learnChatThread.create({
    data: { courseId: chapter.courseId, chapterId, title: "新对话" },
  });
  return NextResponse.json({
    ok: true,
    thread: { id: thread.id, chapterId: thread.chapterId, title: thread.title, at: thread.createdAt.toISOString(), rounds: 0 },
  });
}

export async function DELETE(request: Request) {
  const id = Number(new URL(request.url).searchParams.get("id") ?? 0) || 0;
  if (!Number.isInteger(id) || !id) {
    return NextResponse.json({ ok: false, error: "参数缺失" }, { status: 400 });
  }
  const row = await prisma.learnChatThread.delete({ where: { id } }).catch(() => null);
  // 会话附件的 chat-tmp 资产连带删（临时区随线程走）
  void purgeSessionAssets(row?.attachments);
  return NextResponse.json({ ok: true });
}
