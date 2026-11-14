import { prisma } from "@/lib/prisma";

/** 版本图谱数据：GET ?docId= → 该会话的 commit 链（按时间正序，上限 300 条） */
export async function GET(req: Request) {
  const docId = Number(new URL(req.url).searchParams.get("docId") ?? 0);
  if (!Number.isInteger(docId) || docId <= 0) {
    return Response.json({ ok: false, error: "bad docId" }, { status: 400 });
  }
  const [list, doc] = await Promise.all([
    prisma.statementCommit.findMany({
      where: { docId },
      orderBy: { id: "desc" },
      take: 300,
      select: {
        id: true,
        parentId: true,
        at: true,
        action: true,
        content: true,
        patch: true,
        additions: true,
        deletions: true,
        words: true,
        messageIndex: true,
      },
    }),
    prisma.statementDoc.findUnique({ where: { id: docId }, select: { headId: true } }),
  ]);
  // 时间正序返回（旧→新）：弹窗自行倒序展示（新→旧），调用方取末尾即最近动作
  return Response.json({ ok: true, commits: list.reverse(), headId: doc?.headId ?? null }, { headers: { "Cache-Control": "no-store" } });
}
