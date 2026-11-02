import fs from "node:fs/promises";
import path from "node:path";

import { UPLOAD_ROOT } from "@/lib/files";
import { prisma } from "@/lib/prisma";

const TYPES: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  doc: "application/msword",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  txt: "text/plain; charset=utf-8",
};

/** 往来邮件附件：/api/mail/attachment?id=邮件ID&i=附件序号（&dl=1 下载） */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const id = Number(url.searchParams.get("id"));
  const index = Number(url.searchParams.get("i"));
  const download = url.searchParams.get("dl") === "1";
  if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(index)) {
    return new Response("bad id", { status: 400 });
  }

  const mail = await prisma.advisorMail.findUnique({ where: { id }, select: { attachments: true } });
  if (!mail) return new Response("not found", { status: 404 });

  const list = JSON.parse(mail.attachments || "[]") as {
    name: string;
    ext: string;
    storedPath: string;
  }[];
  const att = list[index];
  if (!att) return new Response("not found", { status: 404 });

  const abs = path.resolve(path.join(process.cwd(), att.storedPath));
  if (!abs.startsWith(path.resolve(UPLOAD_ROOT))) {
    return new Response("forbidden", { status: 403 });
  }

  let buf: Buffer;
  try {
    buf = await fs.readFile(abs);
  } catch {
    return new Response("file missing", { status: 404 });
  }

  const type = TYPES[att.ext.toLowerCase()] ?? "application/octet-stream";
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": type,
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(att.name)}`,
      "Cache-Control": "private, max-age=60",
    },
  });
}
