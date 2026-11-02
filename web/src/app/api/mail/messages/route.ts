import { prisma } from "@/lib/prisma";

/** 某位导师的往来邮件（对话流，时间正序）：GET ?advisorId=N */
export async function GET(request: Request) {
  const advisorId = Number(new URL(request.url).searchParams.get("advisorId"));
  if (!Number.isInteger(advisorId)) {
    return Response.json({ ok: false, error: "bad id" }, { status: 400 });
  }
  const mails = await prisma.advisorMail.findMany({
    where: { advisorId },
    orderBy: { sentAt: "asc" },
    select: {
      id: true,
      direction: true,
      subject: true,
      body: true,
      html: true,
      attachments: true,
      sentAt: true,
      inReplyTo: true,
      messageId: true,
    },
  });
  return Response.json({ ok: true, mails });
}
