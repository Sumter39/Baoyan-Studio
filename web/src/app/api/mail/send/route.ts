import { prisma } from "@/lib/prisma";
import { firstSubject, replySubject, sendMail } from "@/features/advisors/mail/send";
import { saveAttachment, sanitizeMailHtml } from "@/features/advisors/mail/sync";

/** 硬编码软限制：防手抖与触发邮箱风控的保险丝 */
const DAILY_OUT_LIMIT = 50;
const SAME_ADVISOR_COOLDOWN_MS = 30_000;
const BODY_MAX = 10_000;
/** 附件总大小：常见邮箱 50MB 上限 × 90%，留 base64 编码与网关余量 */
const ATTACH_MAX_TOTAL = 45 * 1024 * 1024;

/** 主题预填：GET ?advisorId= → { subject }（空对话按档案模板，有往来信按 Re:） */
export async function GET(req: Request) {
  const advisorId = Number(new URL(req.url).searchParams.get("advisorId"));
  if (!Number.isInteger(advisorId) || advisorId <= 0) {
    return Response.json({ ok: false, error: "bad advisorId" }, { status: 400 });
  }
  const last = await prisma.advisorMail.findFirst({
    where: { advisorId },
    orderBy: { sentAt: "desc" },
    select: { subject: true },
  });
  if (last?.subject) {
    return Response.json({ ok: true, subject: replySubject(last.subject) });
  }
  const advisor = await prisma.advisor.findUnique({ where: { id: advisorId } });
  const profile = await prisma.profile.findFirst();
  return Response.json({
    ok: true,
    subject: firstSubject([
      profile?.school,
      profile?.name,
      profile?.college,
      profile?.major,
    ]),
  });
}

/** 发送邮件（multipart 表单，支持附件）：发送 + 本地落库 out 记录，气泡即时显示 */
export async function POST(req: Request) {
  const form = await req.formData().catch(() => null);
  if (!form) return Response.json({ ok: false, error: "请求体解析失败" }, { status: 400 });
  const advisorId = Number(form.get("advisorId") ?? 0);
  const subject = String(form.get("subject") ?? "").trim();
  const body = String(form.get("body") ?? "").replace(/\r\n/g, "\n").trim();
  // 撰写栏带来的富文本：服务端再消毒一次（与收件 HTML 同一白名单）才入库与外发
  const html = body ? sanitizeMailHtml(String(form.get("html") ?? "")).slice(0, 100_000) : "";
  const files = form.getAll("attachments").filter((f): f is File => f instanceof File && f.size > 0);
  if (!Number.isInteger(advisorId) || advisorId <= 0) {
    return Response.json({ ok: false, error: "缺少 advisorId" }, { status: 400 });
  }
  if (!subject || subject.length > 200) {
    return Response.json({ ok: false, error: "主题为空或超长（≤200 字）" }, { status: 400 });
  }
  if (!body || body.length > BODY_MAX) {
    return Response.json({ ok: false, error: `正文为空或超过 ${BODY_MAX} 字` }, { status: 400 });
  }
  const totalAtt = files.reduce((n, f) => n + f.size, 0);
  if (totalAtt > ATTACH_MAX_TOTAL) {
    return Response.json(
      { ok: false, error: `附件总大小 ${(totalAtt / 1024 / 1024).toFixed(1)}MB 超过上限 45MB` },
      { status: 400 },
    );
  }

  const advisor = await prisma.advisor.findUnique({ where: { id: advisorId } });
  if (!advisor?.email) {
    return Response.json({ ok: false, error: "该导师没有邮箱" }, { status: 400 });
  }

  // 软限制一：同导师 60 秒冷却（防手抖连发）
  const lastToAdvisor = await prisma.advisorMail.findFirst({
    where: { advisorId, direction: "out" },
    orderBy: { sentAt: "desc" },
    select: { sentAt: true },
  });
  if (lastToAdvisor && Date.now() - lastToAdvisor.sentAt.getTime() < SAME_ADVISOR_COOLDOWN_MS) {
    return Response.json(
      { ok: false, error: "一分钟内刚给这位导师发过邮件，请稍候再发" },
      { status: 429 },
    );
  }
  // 软限制二：全局每日 50 封（已发送文件夹回捞的也算，口径与邮箱风控一致）
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const sentToday = await prisma.advisorMail.count({
    where: { direction: "out", sentAt: { gte: todayStart } },
  });
  if (sentToday >= DAILY_OUT_LIMIT) {
    return Response.json(
      { ok: false, error: `今日已发送 ${sentToday} 封，达到保护上限，明天再发` },
      { status: 429 },
    );
  }

  // 发送走该对话自己的邮箱：有往来信用往来信的账号，空对话用第一个绑定账号
  const lastAny = await prisma.advisorMail.findFirst({
    where: { advisorId },
    orderBy: { sentAt: "desc" },
    select: { accountId: true, messageId: true },
  });
  const account = await prisma.mailAccount.findUnique({
    where: { id: lastAny?.accountId ?? (await prisma.mailAccount.findFirst({ select: { id: true } }))?.id ?? 0 },
  });
  if (!account) {
    return Response.json({ ok: false, error: "尚未绑定邮箱" }, { status: 400 });
  }

  const profile = await prisma.profile.findFirst();
  // 引用头指向老师最近的一封来信（老师回信时引用链才能串起来）
  const lastIn = await prisma.advisorMail.findFirst({
    where: { advisorId, direction: "in" },
    orderBy: { sentAt: "desc" },
    select: { messageId: true },
  });

  try {
    // 本地落库 direction=out（气泡即时显示）。注意 QQ SMTP 直发的信不会进 IMAP 可见的
    // 已发送文件夹（实测），所以必须本地记；messageId 用 nodemailer 原始 ID，与
    // 投递副本被改写的 tencent_* ID 不同，不会重复。
    const attachments = await Promise.all(
      files.map(async (f) => {
        const content = Buffer.from(await f.arrayBuffer());
        // 附件同时落盘一份：面板里自己发的附件也能预览/下载（与收件附件同一套存储）
        const saved = await saveAttachment({ filename: f.name, contentType: f.type, content });
        return { saved, filename: f.name, contentType: f.type, content };
      }),
    );
    const messageId = await sendMail({
      account,
      fromName: profile?.name ?? "保研 Studio",
      to: advisor.email,
      subject,
      body,
      html,
      inReplyTo: lastIn?.messageId ?? null,
      attachments: attachments.map(({ filename, content, contentType }) => ({ filename, content, contentType })),
    });
    await prisma.advisorMail.create({
      data: {
        accountId: account.id,
        advisorId,
        direction: "out",
        messageId,
        inReplyTo: lastIn?.messageId ?? "",
        subject,
        body,
        html,
        attachments: attachments.length ? JSON.stringify(attachments.map((a) => a.saved)) : "[]",
        sentAt: new Date(),
        // 自己发的信无需 AI 分析，直接标记避免进「未分析」统计
        aiAnalyzedAt: new Date(),
      },
    });
    return Response.json({ ok: true });
  } catch (e) {
    const msg = e instanceof Error ? e.message.slice(0, 200) : String(e);
    console.error("[mail-send]", msg);
    return Response.json({ ok: false, error: `发送失败：${msg}` }, { status: 500 });
  }
}
