import { parseAttachments, removeEntryForce, serializeAttachments, toView } from "@/lib/ai/session-attachments";
import { prisma } from "@/lib/prisma";

/** 会话附件摘除（附件栏 × 强制摘除）：无视引用计数直接移除条目并连带删 chat-tmp 资产。
 *  writer 按 docId、course 按 threadId 定位各自的 attachments JSON；返回最新清单供前端同步。 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as
    | { scope?: string; ownerId?: number; key?: string }
    | null;
  const ownerId = Number(body?.ownerId ?? 0) || 0;
  const key = typeof body?.key === "string" ? body.key : "";
  if (!ownerId || !key || (body?.scope !== "writer" && body?.scope !== "course")) {
    return Response.json({ ok: false, error: "参数缺失" }, { status: 400 });
  }
  if (body?.scope === "writer") {
    const doc = await prisma.statementDoc.findUnique({ where: { id: ownerId }, select: { attachments: true } });
    if (!doc) return Response.json({ ok: false, error: "会话不存在" }, { status: 404 });
    const { list, removedName } = await removeEntryForce(parseAttachments(doc.attachments), key);
    await prisma.statementDoc.update({ where: { id: ownerId }, data: { attachments: serializeAttachments(list) } });
    return Response.json({ ok: true, removedName, attachments: toView(list) });
  }
  const thread = await prisma.learnChatThread.findUnique({ where: { id: ownerId }, select: { attachments: true } });
  if (!thread) return Response.json({ ok: false, error: "会话不存在" }, { status: 404 });
  const { list, removedName } = await removeEntryForce(parseAttachments(thread.attachments), key);
  await prisma.learnChatThread.update({ where: { id: ownerId }, data: { attachments: serializeAttachments(list) } });
  return Response.json({ ok: true, removedName, attachments: toView(list) });
}

/** 附件栏点 chip 预览本地件的正文快照（原件不落库，文本是唯一存留；TextView 直接 fetch 本端点） */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const scope = url.searchParams.get("scope");
  const ownerId = Number(url.searchParams.get("ownerId") ?? 0) || 0;
  const key = url.searchParams.get("key") ?? "";
  if (!ownerId || !key || (scope !== "writer" && scope !== "course")) {
    return Response.json({ ok: false, error: "参数缺失" }, { status: 400 });
  }
  const row =
    scope === "writer"
      ? await prisma.statementDoc.findUnique({ where: { id: ownerId }, select: { attachments: true } })
      : await prisma.learnChatThread.findUnique({ where: { id: ownerId }, select: { attachments: true } });
  const entry = parseAttachments(row?.attachments).find((e) => e.key === key);
  if (!entry) return new Response("not found", { status: 404 });
  return new Response(entry.text ?? "", {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}
