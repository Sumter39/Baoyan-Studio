import { createHash, randomUUID } from "crypto";
import { existsSync, mkdirSync, writeFileSync } from "fs";
import { join } from "path";
import { ImapFlow, MailboxLockObject } from "imapflow";
import { simpleParser, ParsedMail } from "mailparser";
import sanitizeHtml from "sanitize-html";
import { prisma } from "@/lib/prisma";
import { UPLOAD_ROOT } from "@/lib/files";
import { decryptSecret } from "@/lib/secrets";
import { toStoredPath } from "@/lib/files/stored-path";

export type SyncResult = {
  ok: boolean;
  error?: string;
  added: number;
  advisors: { id: number; name: string; added: number }[];
};

/** 校验授权码能否登录（绑定时用） */
export async function verifyLogin(
  email: string,
  authCode: string,
  host: string,
  port: number,
): Promise<{ ok: boolean; error?: string }> {
  const client = new ImapFlow({
    host,
    port,
    secure: true,
    auth: { user: email, pass: authCode },
    logger: false,
    connectionTimeout: 15000,
    greetingTimeout: 15000,
  });
  try {
    await client.connect();
    return { ok: true };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/AUTHENTICATIONFAILED|invalid/i.test(msg)) {
      return { ok: false, error: "授权码或邮箱不正确（IMAP 认证失败）" };
    }
    return { ok: false, error: `连接失败：${msg}` };
  } finally {
    try {
      client.close();
    } catch {
      /* 连接未建立时 close 抛错，忽略 */
    }
  }
}

/** 把块级元素的 text-indent 折算成全角空格（Word「首行缩进 2 字符」= 21pt @ 10.5pt 字号） */
function indentFromStyle(style: string): string {
  const m = style.match(/text-indent\s*:\s*(-?[\d.]+)(pt|px|em|cm|mm)?/i);
  if (!m) return "";
  const v = parseFloat(m[1]);
  const unit = (m[2] ?? "pt").toLowerCase();
  if (v <= 0) return "";
  if (unit === "em") return "\u3000".repeat(Math.max(1, Math.round(v)));
  const pt = unit === "px" ? v * 0.75 : unit === "cm" ? v * 28.35 : unit === "mm" ? v * 2.835 : v;
  return "\u3000".repeat(Math.max(1, Math.round(pt / 10.5)));
}

function htmlToText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    // 块级开标签：换行并按首行缩进折算全角空格；闭标签与 br：换行
    .replace(/<(p|div|h[1-6]|tr|li)[^>]*>/gi, (tag) => {
      const style = tag.match(/style\s*=\s*"([^"]*)"/i)?.[1] ?? "";
      return `\n${indentFromStyle(style)}`;
    })
    .replace(/<\/(p|div|h[1-6]|tr|li|table|ul|ol|blockquote)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, "\u00a0")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function extractText(parsed: ParsedMail): string {
  // HTML 里的段首缩进（text-indent）只存在于样式里，parsed.text 提取时会丢，优先走 HTML
  if (parsed.html) return typeof parsed.html === "string" ? htmlToText(parsed.html) : "";
  if (parsed.text?.trim()) return parsed.text.trim();
  return "";
}

/** 消毒邮件 HTML：只留结构与排版属性，剥掉脚本/图片/字体颜色等，供气泡安全渲染（收信与发信共用） */
export function sanitizeMailHtml(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: [
      "p", "div", "span", "br", "b", "strong", "i", "em", "u", "s", "a",
      "ul", "ol", "li", "blockquote", "h1", "h2", "h3", "h4", "h5", "h6",
      "table", "thead", "tbody", "tr", "td", "th",
    ],
    allowedAttributes: { a: ["href"], "*": ["style"] },
    allowedStyles: {
      "*": {
        "text-indent": [/^[\d.]+(pt|px|em|cm|mm|%)$/],
        "text-align": [/^(left|right|center|justify)$/],
        "line-height": [/^[\d.]+$/],
      },
    },
    transformTags: {
      a: sanitizeHtml.simpleTransform("a", { rel: "noopener noreferrer" }),
    },
    disallowedTagsMode: "discard",
  });
}

function addrEmail(a: { address?: string | null } | undefined): string {
  return a?.address?.toLowerCase() ?? "";
}

/** 保存附件到 <上传根>/advisor-mail/，返回清单条目（storedPath 为相对上传根的 key） */
export async function saveAttachment(att: {
  filename?: string | false;
  contentType?: string;
  content: Buffer;
}) {
  const name = att.filename || "附件";
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "bin";
  const stored = `${randomUUID()}.${ext}`;
  const dir = join(UPLOAD_ROOT, "advisor-mail");
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  const fileAbs = join(dir, stored);
  writeFileSync(fileAbs, att.content);
  return {
    name,
    ext,
    size: att.content.length,
    storedPath: toStoredPath(fileAbs),
  };
}

type FolderWatermark = { uidValidity: string; lastUid: number };

/** 列出需要同步的文件夹：收件箱 + 所有「已发送」 */
async function pickFolders(client: ImapFlow) {
  const list = await client.list();
  const sent = list.filter(
    (m) => m.specialUse === "\\Sent" || /sent|已发送/i.test(m.path),
  );
  return ["INBOX", ...sent.map((m) => m.path)];
}

/** 单个账号增量同步 */
export async function syncAccount(accountId: number): Promise<SyncResult> {
  const account = await prisma.mailAccount.findUnique({ where: { id: accountId } });
  if (!account) return { ok: false, error: "账号不存在", added: 0, advisors: [] };

  const advisors = await prisma.advisor.findMany({
    select: { id: true, email: true, stage: true, lastAt: true },
  });
  const byEmail = new Map(
    advisors.filter((a) => a.email).map((a) => [a.email.toLowerCase(), a]),
  );

  const client = new ImapFlow({
    host: account.imapHost,
    port: account.imapPort,
    secure: true,
    auth: { user: account.email, pass: decryptSecret(account.authCode) },
    logger: false,
    connectionTimeout: 20000,
    greetingTimeout: 20000,
  });

  const result: SyncResult = { ok: true, added: 0, advisors: [] };
  const advisorHits = new Map<number, number>();
  let watermark: Record<string, FolderWatermark> = {};
  try {
    watermark = JSON.parse(account.watermark || "{}");
  } catch {
    watermark = {};
  }

  let lock: MailboxLockObject | null = null;
  try {
    await client.connect();
    const folders = await pickFolders(client);
    lock = await client.getMailboxLock(folders[0]);

    for (let i = 0; i < folders.length; i++) {
      const path = folders[i];
      if (i > 0) {
        lock.release();
        lock = await client.getMailboxLock(path);
      }
      const box = client.mailbox;
      if (!box) continue;
      const uidValidity = String(box.uidValidity);
      const wm = watermark[path];
      // uidValidity 变了说明文件夹重建过，从头重新拉
      const fromUid = wm && wm.uidValidity === uidValidity ? wm.lastUid + 1 : 1;

      // 只取信封判断是否命中导师，命中才下载正文；顺带记录本轮最大 uid 作同步水位
      const matched: { uid: number; out: boolean }[] = [];
      let maxUid = wm && wm.uidValidity === uidValidity ? wm.lastUid : 0;
      for await (const msg of client.fetch({ uid: `${fromUid}:*` }, { envelope: true, uid: true })) {
        if (msg.uid > maxUid) maxUid = msg.uid;
        const env = msg.envelope;
        if (!env) continue;
        const from = env.from?.[0] ? addrEmail(env.from[0]) : "";
        const to = (env.to ?? []).map(addrEmail);
        const out = path !== "INBOX";
        const peer = out ? to : [from];
        if (peer.some((e) => byEmail.has(e))) matched.push({ uid: msg.uid, out });
      }
      watermark[path] = { uidValidity, lastUid: maxUid };

      for (const { uid, out } of matched) {
        const { content } = await client.download(uid, "", { uid: true });
        if (!content) continue;
        const parsed = await simpleParser(content);
        const messageId = parsed.messageId || `<gen-${createHash("sha1").update(`${path}-${uid}-${uidValidity}`).digest("hex")}>`;
        const exists = await prisma.advisorMail.findUnique({ where: { messageId } });
        if (exists) continue;

        const toList = parsed.to
          ? Array.isArray(parsed.to)
            ? parsed.to
            : [parsed.to]
          : [];
        const peer = out
          ? toList.flatMap((a) => a.value.map(addrEmail)).find((e) => byEmail.has(e))
          : addrEmail(parsed.from?.value[0]);
        const advisor = peer ? byEmail.get(peer) : undefined;
        if (!advisor) continue;

        const attachments = await Promise.all(
          (parsed.attachments ?? [])
            .filter((a) => a.content && a.size < 15 * 1024 * 1024)
            .map(saveAttachment),
        );

        await prisma.advisorMail.create({
          data: {
            accountId: account.id,
            advisorId: advisor.id,
            direction: out ? "out" : "in",
            messageId,
            inReplyTo: parsed.inReplyTo ?? "",
            subject: parsed.subject ?? "",
            body: extractText(parsed).slice(0, 50000),
            html: typeof parsed.html === "string" && parsed.html ? sanitizeMailHtml(parsed.html).slice(0, 100000) : "",
            attachments: JSON.stringify(attachments),
            sentAt: parsed.date ?? new Date(),
          },
        });
        result.added += 1;
        advisorHits.set(advisor.id, (advisorHits.get(advisor.id) ?? 0) + 1);

        // 来信自动推进度：已发信 → 待确认（意向是否明确由用户自己判断）；并刷新最近联系
        const dateStr = (parsed.date ?? new Date()).toISOString().slice(0, 10);
        const patch: { stage?: string; lastAt?: string } = {};
        if (!out && advisor.stage === "已发信") patch.stage = "待确认";
        if (advisor.lastAt < dateStr) patch.lastAt = dateStr;
        if (Object.keys(patch).length) {
          await prisma.advisor.update({ where: { id: advisor.id }, data: patch });
        }
      }
    }
  } catch (e) {
    result.ok = false;
    result.error = e instanceof Error ? e.message : String(e);
  } finally {
    try {
      lock?.release();
      client.close();
    } catch {
      /* 连接异常时兜底，忽略 */
    }
  }

  if (result.ok) {
    await prisma.mailAccount.update({
      where: { id: accountId },
      data: { watermark: JSON.stringify(watermark), lastSyncAt: new Date() },
    });
  }
  result.advisors = [...advisorHits.entries()].map(([id, n]) => ({
    id,
    name: "",
    added: n,
  }));
  return result;
}
