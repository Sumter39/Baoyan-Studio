import nodemailer from "nodemailer";
import { decryptSecret } from "@/lib/mail-crypto";
import type { MailAccount } from "@prisma/client";

/** 发信 SMTP 主机推导：QQ/163/126/Gmail/Outlook 可从 imapHost 推出，其余返回 null */
export function deriveSmtpHost(imapHost: string): string | null {
  const h = imapHost.toLowerCase();
  if (h.includes("qq.")) return "smtp.qq.com";
  if (h.includes("163.")) return "smtp.163.com";
  if (h.includes("126.")) return "smtp.126.com";
  if (h.includes("gmail.")) return "smtp.gmail.com";
  if (h.includes("outlook") || h.includes("office365") || h.includes("hotmail")) return "smtp.office365.com";
  return null;
}

/** 发送结果里拿干净 Message-ID（nodemailer 返回 <...>，库里存裸 id 与 IMAP 对齐） */
export function cleanMessageId(id: string): string {
  return id.replace(/^</, "").replace(/>$/, "");
}

export async function sendMail(options: {
  account: MailAccount;
  fromName: string;
  to: string;
  subject: string;
  body: string;
  /** 消毒后的 HTML 正文；缺省时用转义纯文本兜底 */
  html?: string | null;
  inReplyTo?: string | null;
  attachments?: { filename: string; content: Buffer; contentType?: string }[];
}): Promise<string> {
  const { account, fromName, to, subject, body, html, inReplyTo, attachments } = options;
  const host = account.smtpHost || deriveSmtpHost(account.imapHost);
  if (!host) {
    throw new Error(`无法从 IMAP 地址（${account.imapHost}）推导 SMTP 服务器，请到邮箱设置补填`);
  }
  const port = account.smtpPort || 465;
  const transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user: account.email, pass: decryptSecret(account.authCode) },
  });
  const info = await transporter.sendMail({
    from: `"${fromName}" <${account.email}>`,
    to,
    subject,
    // 正文同时给纯文本与 HTML：对方客户端各自取最合适的；HTML 优先用传入的富文本
    text: body,
    html: html?.trim()
      ? html
      : `<div style="font-family:inherit;white-space:pre-wrap">${body
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")}</div>`,
    ...(inReplyTo ? { inReplyTo, references: inReplyTo } : {}),
    ...(attachments?.length ? { attachments } : {}),
  });
  return cleanMessageId(info.messageId);
}

/** 首封自荐信的默认主题：按 Profile/导师信息拼接，空字段自动跳过 */
export function firstSubject(parts: (string | null | undefined)[]): string {
  return ["保研自荐信", ...parts.map((p) => (p ?? "").trim()).filter(Boolean)].join("-");
}

/** 回信主题：剥掉历史里的 Re:/转发 前缀后统一加 Re: */
export function replySubject(raw: string): string {
  const stripped = raw.replace(/^(?:\s*(?:回复|转发|Fwd)\s*[：:]|\s*Re\s*:)+\s*/gi, "").trim();
  return `Re: ${stripped}`;
}
