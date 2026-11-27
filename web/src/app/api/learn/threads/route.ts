import { prisma } from "@/lib/prisma";
import { NextResponse } from "next/server";
import { parseAttachments, purgeSessionAssets, toView } from "@/lib/ai/session-attachments";

/** 独立对话线程列表：左栏按最近活跃排序，最后上下文章节只用于打开时定位正文。 */
export async function GET(request: Request) {
  const courseId = Number(new URL(request.url).searchParams.get("courseId") ?? 0) || 0;
  if (!Number.isInteger(courseId) || !courseId) {
    return NextResponse.json({ ok: false, error: "参数缺失" }, { status: 400 });
  }
  const rows = await prisma.learnChatThread.findMany({
    where: { courseId },
    orderBy: { updatedAt: "desc" },
    select: { id: true, title: true, attachments: true, updatedAt: true, messages: { orderBy: { id: "desc" }, take: 1, select: { contextChapterId: true } } },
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
        lastContextChapterId: t.messages[0]?.contextChapterId ?? null,
        title: t.title,
        at: t.updatedAt.toISOString(),
        rounds: roundsByThread.get(t.id) ?? 0,
        attachments: toView(parseAttachments(t.attachments)),
      })),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function DELETE(request: Request) {
  const id = Number(new URL(request.url).searchParams.get("id") ?? 0) || 0;
  if (!Number.isInteger(id) || !id) {
    return NextResponse.json({ ok: false, error: "参数缺失" }, { status: 400 });
  }
  const row = await prisma.learnChatThread.delete({ where: { id } }).catch(() => null);
  // 会话附件的 chat-tmp 资产连带删（临时区随线程走）
  void purgeSessionAssets(row?.attachments).catch(() => {});
  return NextResponse.json({ ok: true });
}
