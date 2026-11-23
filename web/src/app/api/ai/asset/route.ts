import fs from "node:fs/promises";
import path from "node:path";
import { Jimp } from "jimp";

import { dataProfile } from "@/lib/data-profile";
import { hashHex, readChatTmpAsset } from "@/lib/ai/session-attachments";

/** 对话图片资产（chat-tmp 临时区，不进 Material 表）：POST 压缩落盘（hash 命名同图天然去重），
 *  GET 供历史回放显图与卡片缩略图。路径校验只认 chat-tmp 前缀，防目录穿越。 */

/** 单张图片上传上限（与 composer 一致） */
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
/** token 最省档：长边 >1568 等比缩（只缩不放），jpeg q85 重编码；≤1568 原样直出不重编码 */
const MAX_LONG_EDGE = 1568;
const JPEG_QUALITY = 85;

/** 可压缩处理的扩展名；HEIC/AVIF/SVG jimp 解不了（SVG 矢量图 VL 也读不了），明确拒收 */
const COMPRESSIBLE = new Set(["png", "jpg", "jpeg", "webp", "gif", "bmp"]);
const REJECT_MESSAGE: Record<string, string> = {
  heic: "HEIC 图片请转 JPG/PNG 后再添加",
  avif: "AVIF 图片请转 JPG/PNG 后再添加",
  svg: "SVG 矢量图请转 PNG 后再添加",
};

const MIME_BY_EXT: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  bmp: "image/bmp",
};

/** 纯 JS 尺寸解析（png/jpg/gif/bmp 文件头）：≤1568 的图不需要解码，免 jimp 开销 */
function probeSize(buf: Buffer): { width: number; height: number } | null {
  try {
    if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47) {
      return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    }
    if (buf.length > 10 && buf.readUInt16BE(0) === 0xffd8) {
      // JPEG 扫 SOF 段取尺寸
      let i = 2;
      while (i + 9 < buf.length) {
        if (buf[i] !== 0xff) break;
        const marker = buf[i + 1];
        const len = buf.readUInt16BE(i + 2);
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
          return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
        }
        i += 2 + len;
      }
      return null;
    }
    if (buf.length > 10 && buf.toString("ascii", 0, 3) === "GIF") {
      return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
    }
    if (buf.length > 26 && buf.readUInt16LE(0) === 0x424d) {
      return { width: buf.readInt32LE(18), height: Math.abs(buf.readInt32LE(22)) };
    }
  } catch {
    return null;
  }
  return null;
}

export async function POST(req: Request) {
  try {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return Response.json({ ok: false, error: "缺少文件" }, { status: 400 });
    if (file.size > MAX_IMAGE_BYTES) {
      return Response.json({ ok: false, error: "单张图片需小于 8 MB" }, { status: 400 });
    }
    const ext = (file.name.split(".").pop() ?? "").toLowerCase();
    if (REJECT_MESSAGE[ext]) return Response.json({ ok: false, error: REJECT_MESSAGE[ext] }, { status: 400 });
    if (!COMPRESSIBLE.has(ext)) {
      return Response.json({ ok: false, error: "暂不支持该图片格式，请用 JPG/PNG/WebP/GIF/BMP" }, { status: 400 });
    }

    const src: Buffer = Buffer.from(await file.arrayBuffer());
    let out: Buffer | Uint8Array = src;
    let outExt = ext;
    const size = probeSize(src);
    const longEdge = size ? Math.max(size.width, size.height) : null;
    if (longEdge === null || longEdge > MAX_LONG_EDGE) {
      // 尺寸解析不出或超长边：走 jimp 解码（GIF 取第一帧，可接受）
      const img = await Jimp.read(src).catch(() => null);
      if (!img) return Response.json({ ok: false, error: "图片解析失败，请换一张试试" }, { status: 400 });
      const w = img.bitmap.width;
      const h = img.bitmap.height;
      const long = Math.max(w, h);
      if (long > MAX_LONG_EDGE) {
        const ratio = MAX_LONG_EDGE / long;
        img.resize({ w: Math.max(1, Math.round(w * ratio)), h: Math.max(1, Math.round(h * ratio)) });
        out = await img.getBuffer("image/jpeg", { quality: JPEG_QUALITY });
        outExt = "jpg";
      }
    }

    const hash = hashHex(Buffer.from(out));
    const name = `${hash}.${outExt}`;
    const dir = path.resolve(dataProfile.uploadRoot, "chat-tmp");
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, name), out);
    const rel = `chat-tmp/${name}`;
    const mime = MIME_BY_EXT[outExt] ?? "application/octet-stream";
    return Response.json({
      ok: true,
      path: rel,
      url: `/api/ai/asset?path=${encodeURIComponent(rel)}`,
      key: `a${hash}`,
      dataUrl: `data:${mime};base64,${Buffer.from(out).toString("base64")}`,
    });
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : "图片处理失败" }, { status: 500 });
  }
}

/** 历史回放显图 / 缩略图：只认 chat-tmp 前缀（resolveChatTmp 再拦穿越），文件丢失回 404 */
export async function GET(req: Request) {
  const rel = new URL(req.url).searchParams.get("path") ?? "";
  const buf = await readChatTmpAsset(rel);
  if (!buf) return new Response("not found", { status: 404 });
  const ext = (rel.split(".").pop() ?? "").toLowerCase();
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": MIME_BY_EXT[ext] ?? "application/octet-stream",
      "Cache-Control": "private, max-age=3600",
    },
  });
}
