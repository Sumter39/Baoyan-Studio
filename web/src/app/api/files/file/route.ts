import fs from "node:fs/promises";

import { prisma } from "@/lib/prisma";
import { resolveStored } from "@/lib/files/stored-path";

const TYPES: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  bmp: "image/bmp",
  svg: "image/svg+xml",
  avif: "image/avif",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  doc: "application/msword",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  pptm: "application/vnd.ms-powerpoint.presentation.macroEnabled.12",
  ppsx: "application/vnd.openxmlformats-officedocument.presentationml.slideshow",
  ppsm: "application/vnd.ms-powerpoint.slideshow.macroEnabled.12",
  potx: "application/vnd.openxmlformats-officedocument.presentationml.template",
  potm: "application/vnd.ms-powerpoint.template.macroEnabled.12",
  ppt: "application/vnd.ms-powerpoint",
  pot: "application/vnd.ms-powerpoint",
  pps: "application/vnd.ms-powerpoint",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xlsm: "application/vnd.ms-excel.sheet.macroEnabled.12",
  xls: "application/vnd.ms-excel",
  csv: "text/csv; charset=utf-8",
  tsv: "text/tab-separated-values; charset=utf-8",
  md: "text/markdown; charset=utf-8",
  markdown: "text/markdown; charset=utf-8",
  txt: "text/plain; charset=utf-8",
};

/** 文件预览与下载：/api/files/file?id=N（&dl=1 下载） */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const id = Number(url.searchParams.get("id"));
  const download = url.searchParams.get("dl") === "1";
  if (!Number.isInteger(id) || id <= 0) {
    return new Response("bad id", { status: 400 });
  }
  const row = await prisma.material.findUnique({ where: { id } });
  if (!row?.storedPath) return new Response("not found", { status: 404 });

  const abs = resolveStored(row.storedPath);
  // 只允许读存储根目录里的文件
  if (!abs) {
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
