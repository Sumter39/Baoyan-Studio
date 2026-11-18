import { prisma } from "@/lib/prisma";
import { encryptSecret } from "@/lib/secrets";
import { verifyLogin } from "@/features/advisors/mail/sync";

/** 按邮箱域名推导 IMAP 配置；未识别的域名让用户手填 */
function imapConfigFor(email: string): { host: string; port: number } | null {
  const domain = email.split("@")[1]?.toLowerCase() ?? "";
  const map: Record<string, string> = {
    "qq.com": "imap.qq.com",
    "foxmail.com": "imap.qq.com",
    "163.com": "imap.163.com",
    "126.com": "imap.126.com",
    "yeah.net": "imap.yeah.net",
    "gmail.com": "imap.gmail.com",
    "outlook.com": "outlook.office365.com",
    "hotmail.com": "outlook.office365.com",
  };
  const host = map[domain] ?? (domain ? `imap.${domain}` : "");
  return host ? { host, port: 993 } : null;
}

/** 已绑定邮箱（授权码只回传是否已设置，不回明文；mailCount 供解绑确认提示） */
export async function GET() {
  const accounts = await prisma.mailAccount.findMany({
    select: { id: true, email: true, lastSyncAt: true, _count: { select: { mails: true } } },
    orderBy: { id: "asc" },
  });
  return Response.json({
    ok: true,
    accounts: accounts.map(({ _count, ...a }) => ({ ...a, mailCount: _count.mails })),
  });
}

/** 绑定邮箱：POST { email, authCode } —— 先验证登录，通过后加密入库并触发首次同步 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const email = String(body?.email ?? "").trim().toLowerCase();
  const authCode = String(body?.authCode ?? "").trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !authCode) {
    return Response.json({ ok: false, error: "邮箱或授权码格式不对" }, { status: 400 });
  }

  const cfg = imapConfigFor(email);
  if (!cfg) {
    return Response.json({ ok: false, error: "暂不支持该邮箱域名" }, { status: 400 });
  }

  const verify = await verifyLogin(email, authCode, cfg.host, cfg.port);
  if (!verify.ok) {
    return Response.json({ ok: false, error: verify.error }, { status: 400 });
  }

  const account = await prisma.mailAccount.upsert({
    where: { email },
    create: { email, imapHost: cfg.host, imapPort: cfg.port, authCode: encryptSecret(authCode) },
    update: { authCode: encryptSecret(authCode), watermark: "{}" },
    select: { id: true, email: true },
  });
  return Response.json({ ok: true, account });
}

/** 解绑：DELETE ?id=N —— 只停同步，历史往来信件保留（accountId 置空） */
export async function DELETE(request: Request) {
  const id = Number(new URL(request.url).searchParams.get("id"));
  if (!Number.isInteger(id)) {
    return Response.json({ ok: false, error: "bad id" }, { status: 400 });
  }
  await prisma.$transaction([
    prisma.advisorMail.updateMany({ where: { accountId: id }, data: { accountId: null } }),
    prisma.mailAccount.delete({ where: { id } }),
  ]);
  return Response.json({ ok: true });
}
