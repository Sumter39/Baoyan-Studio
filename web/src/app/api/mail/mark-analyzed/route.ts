import { prisma } from "@/lib/prisma";

/**
 * 人工切换分析状态：POST { advisorId, revert? }
 * - 默认：全部未分析来信记 aiAnalyzedAt = 现在（已人工分析，AI 批量分析会跳过）
 * - revert: true：清空该导师全部已分析来信的 aiAnalyzedAt（恢复为未分析，AI 可重新分析）
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const advisorId = Number(body?.advisorId);
  if (!Number.isInteger(advisorId)) {
    return Response.json({ ok: false, error: "bad advisorId" }, { status: 400 });
  }
  if (body?.revert) {
    const r = await prisma.advisorMail.updateMany({
      where: { advisorId, direction: "in", aiAnalyzedAt: { not: null } },
      data: { aiAnalyzedAt: null },
    });
    return Response.json({ ok: true, reverted: r.count });
  }
  const r = await prisma.advisorMail.updateMany({
    where: { advisorId, direction: "in", aiAnalyzedAt: null },
    data: { aiAnalyzedAt: new Date() },
  });
  return Response.json({ ok: true, marked: r.count });
}
