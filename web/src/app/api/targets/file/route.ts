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
  gif: "image/gif",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  doc: "application/msword",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ppt: "application/vnd.ms-powerpoint",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  md: "text/markdown; charset=utf-8",
  txt: "text/plain; charset=utf-8",
};

/** 院校附件的预览与下载：/api/targets/file?id=N（&dl=1 下载） */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const id = Number(url.searchParams.get("id"));
  const download = url.searchParams.get("dl") === "1";
  if (!Number.isInteger(id) || id <= 0) {
    return new Response("bad id", { status: 400 });
  }

  const row = await prisma.targetFile.findUnique({ where: { id } });
  if (!row?.storedPath) return new Response("not found", { status: 404 });

  const abs = path.resolve(path.join(process.cwd(), row.storedPath));
  // 只允许读存储根目录里的文件
  if (!abs.startsWith(path.resolve(UPLOAD_ROOT))) {
    return new Response("forbidden", { status: 403 });
  }

  let buf: Buffer;
  try {
    buf = await fs.readFile(abs);
  } catch {
    return new Response("file missing", { status: 404 });
  }

  const type = TYPES[row.ext.toLowerCase()] ?? "application/octet-stream";
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": type,
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(row.name)}`,
      "Cache-Control": "private, max-age=60",
    },
  });
}
