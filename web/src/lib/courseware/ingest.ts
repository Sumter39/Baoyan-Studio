import "server-only";

import crypto from "node:crypto";

import JSZip from "jszip";
import { generateText } from "ai";

import { modelForFeature } from "@/lib/ai";
import { renderAiPrompt } from "@/lib/ai/prompts";
import {
  extractPageBitmaps,
  extractPdfMedia,
  extractPdfPages,
  extractPptxPages,
  SCANNED_PAGE_MIN_CHARS,
} from "@/lib/ai/extract";
import { recordAiUsage } from "@/lib/ai/usage";

/**
 * 课件解析库（server-only，零新依赖）：PDF 文字层 + 扫描页 VL OCR，PPTX 逐页文字 + 内嵌媒体抽图
 * + VL 图说。单页 OCR / 单图图说失败不阻塞主流程；未分配视觉模型直接报错。
 */

/** 媒体候选图的合格线：宽高 ≥150px（PNG/JPEG 字节头可测）且 ≥10KB；webp/gif 只按字节数 */
const MEDIA_MIN_BYTES = 10_240;
const MEDIA_MIN_PIXELS = 150;
/** 每份课件的媒体配额 */
const MEDIA_CAP = 30;
/** 全本扫描时逐页 OCR 的页数上限（极端扫描书退化只转前段） */
const OCR_PAGE_CAP = 60;
const VL_CONCURRENCY = 4;
/** 图片图说 / OCR 的模型与消耗都记在视觉转写（同一 VL 能力） */

export type IngestPage = { page: number; text: string };
export type IngestMedia = { page: number; ext: string; buf: Buffer; caption: string };
export type IngestResult = { pages: IngestPage[]; media: IngestMedia[] };

export type IngestProgress = {
  /** 阶段说明（直接可展示，如「第 3/12 页扫描页转写中」） */
  onStage?: (msg: string) => void;
  /** 中止信号：OCR / 图说逐项与单次调用生效 */
  signal?: AbortSignal;
};

/** 可生成复习文档的课件扩展名（OOXML 变体结构同 pptx 共用一条解析路；老 .ppt/.pps/.pot 二进制格式不认） */
export const INGESTABLE_EXTS = new Set(["pdf", "pptx", "pptm", "ppsx", "ppsm", "potx", "potm"]);

/** 结构化文档扩展名：建课时可直接作正文；经「上传课件」登记后同样走课件生成管线 */
export const STRUCTURED_EXTS = new Set(["md", "markdown", "mdx", "docx", "docm"]);

/** 「上传课件」白名单 = 解析能力清单（补传 / 建课 / 生成入口共用同一份） */
export const COURSEWARE_EXTS = new Set([...INGESTABLE_EXTS, ...STRUCTURED_EXTS]);

/** 字节头解析 PNG/JPEG/GIF 宽高；webp 头形杂不解析（返回 null，调用方只按字节数过滤） */
function imageDims(buf: Buffer, ext: string): { width: number; height: number } | null {
  try {
    if (ext === "png") {
      if (buf.length < 24 || buf.toString("ascii", 1, 4) !== "PNG") return null;
      return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    }
    if (ext === "gif") {
      if (buf.length < 10 || buf.toString("ascii", 0, 3) !== "GIF") return null;
      return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
    }
    if (ext === "jpg" || ext === "jpeg") {
      if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
      let i = 2;
      while (i + 9 < buf.length) {
        if (buf[i] !== 0xff) {
          i++;
          continue;
        }
        const marker = buf[i + 1];
        if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
          i += 2;
          continue;
        }
        const len = buf.readUInt16BE(i + 2);
        // SOF0-SOF15（除 DHT C4 / JPG CC / DAC C8）：第 7 字节起 高2B 宽2B
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
          return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
        }
        i += 2 + len;
      }
    }
  } catch {
    // 字节异常按无法测量处理
  }
  return null;
}

const md5Of = (buf: Buffer) => crypto.createHash("md5").update(buf).digest("hex");

/** VL 逐项转写（OCR 页图 / PPTX 插图）：并发 4、单项失败返回空串；items 的 key 只用作顺序与进度展示 */
async function transcribeBitmaps(
  items: { key: number; buf: Buffer; mime: string }[],
  kind: "ocr" | "caption",
  progress: IngestProgress = {},
): Promise<Map<number, string>> {
  const onStage = progress.onStage;
  const signal = progress.signal;
  const out = new Map<number, string>();
  if (!items.length) return out;
  const mf = await modelForFeature("vision-transcribe");
  if (!mf) throw new Error("课件扫描页与插图识别需要先在 AI 中心给「视觉转写」分配模型");
  const prompt = renderAiPrompt(kind === "ocr" ? "vision-scan-ocr" : "vision-courseware-figure-caption");
  let cursor = 0;
  const worker = async () => {
    while (cursor < items.length && !signal?.aborted) {
      const it = items[cursor++];
      const { key, buf, mime } = it;
      if (kind === "ocr") onStage?.(`扫描页转写 ${key}/${items.length} 页`);
      const start = Date.now();
      try {
        const result = await generateText({
          model: mf.model,
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: prompt },
                { type: "image", image: `data:${mime};base64,${buf.toString("base64")}` },
              ],
            },
          ],
          abortSignal: signal,
        });
        await recordAiUsage({
          feature: "vision-transcribe",
          model: mf.id,
          usage: result.usage,
          durationMs: Date.now() - start,
          meta: { kind, ref: key },
        });
        out.set(key, result.text.trim());
      } catch {
        out.set(key, "");
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(VL_CONCURRENCY, items.length) }, worker));
  return out;
}

async function ingestPdf(buf: Buffer, progress: IngestProgress): Promise<IngestResult> {
  progress.signal?.throwIfAborted();
  let pages: Awaited<ReturnType<typeof extractPdfPages>>;
  try {
    pages = await extractPdfPages(buf, progress.signal);
  } catch (e) {
    if ((e as { name?: string } | null)?.name === "PasswordException") throw new Error("文件已加密，请解除密码后重新上传");
    throw e;
  }
  const sparse = (t: string) => t.replace(/\s/g, "").length < SCANNED_PAGE_MIN_CHARS;
  // 扫描页判定：文字稀疏且页内有内嵌位图；整本稀疏（全是扫描页）= 全本逐页 OCR
  const allSparse = pages.length > 0 && pages.every((p) => sparse(p.text));
  const scanned = allSparse
    ? pages.map((p) => p.page).slice(0, OCR_PAGE_CAP)
    : pages.filter((p) => sparse(p.text) && p.imageCount > 0).map((p) => p.page);
  const texts = new Map<number, string>();
  if (scanned.length) {
    progress.onStage?.(allSparse ? `扫描版课件，转写 ${Math.min(scanned.length, OCR_PAGE_CAP)} 页` : "检测到扫描页，视觉转写中");
    const bmps = await extractPageBitmaps(buf, scanned, progress.signal);
    const items = [...bmps.entries()].sort((a, b) => a[0] - b[0]).map(([key, b]) => ({ key, buf: b, mime: "image/bmp" }));
    for (const [page, text] of await transcribeBitmaps(items, "ocr", progress)) {
      if (text) texts.set(page, text);
    }
  }
  // 内嵌位图 → 插图候选（全页扫描、面积优先、已去重限量）：BMP 直进 VL 与插图链
  const media: IngestMedia[] = [];
  const bmps = await extractPdfMedia(buf, progress.signal);
  if (bmps.length) {
    progress.onStage?.(`抽取插图 ${bmps.length} 张，生成图说`);
    const items = bmps.map((m, i) => ({ key: i, buf: m.bmp, mime: "image/bmp" as const }));
    const captions = await transcribeBitmaps(items, "caption", progress);
    bmps.forEach((m, i) => {
      media.push({ page: m.page, ext: "bmp", buf: m.bmp, caption: captions.get(i) ?? "" });
    });
  }
  return {
    pages: pages.map((p) => ({ page: p.page, text: (texts.get(p.page) || p.text).trim() })),
    media,
  };
}

/** PPTX 内嵌媒体：ppt/media/* 原始字节，页码由 slide rels 反查（取引用它的最小页号）；md5 去重、尺寸/字节过滤、≤30 张 */
async function extractPptxMedia(buf: Buffer, signal?: AbortSignal): Promise<{ page: number; ext: string; data: Buffer }[]> {
  const zip = await JSZip.loadAsync(buf);
  const pageOf = new Map<string, number>();
  for (const name of Object.keys(zip.files).filter((n) => /^ppt\/slides\/_rels\/slide\d+\.xml\.rels$/.test(n))) {
    const no = Number(/slide(\d+)\.xml\.rels$/.exec(name)?.[1]);
    if (!no) continue;
    const xml = await zip.files[name].async("string");
    for (const m of xml.matchAll(/Target="[^"]*media\/([^"]+)"/g)) {
      const key = m[1].toLowerCase();
      pageOf.set(key, Math.min(pageOf.get(key) ?? Infinity, no));
    }
  }
  const out: { page: number; ext: string; data: Buffer }[] = [];
  const seen = new Set<string>();
  const files = Object.keys(zip.files)
    .filter((n) => /^ppt\/media\/[^/]+\.(png|jpe?g|webp|gif)$/i.test(n))
    .sort();
  for (const name of files) {
    if (out.length >= MEDIA_CAP) break;
    signal?.throwIfAborted();
    const data = Buffer.from(await zip.files[name].async("nodebuffer"));
    if (data.length < MEDIA_MIN_BYTES) continue;
    const ext = (/\.([a-z0-9]+)$/i.exec(name)?.[1] ?? "").toLowerCase();
    const dims = imageDims(data, ext);
    if (dims && (dims.width < MEDIA_MIN_PIXELS || dims.height < MEDIA_MIN_PIXELS)) continue;
    const hash = md5Of(data);
    if (seen.has(hash)) continue;
    seen.add(hash);
    out.push({ page: pageOf.get(name.toLowerCase()) ?? 0, ext: ext === "jpeg" ? "jpg" : ext, data });
  }
  return out;
}

async function ingestPptx(buf: Buffer, progress: IngestProgress): Promise<IngestResult> {
  progress.signal?.throwIfAborted();
  const [pages, mediaRaw] = await Promise.all([extractPptxPages(buf), extractPptxMedia(buf, progress.signal)]);
  const media: IngestMedia[] = [];
  if (mediaRaw.length) {
    progress.onStage?.(`抽取插图 ${mediaRaw.length} 张，生成图说`);
    const IMAGE_MIME: Record<string, string> = {
      png: "image/png",
      jpg: "image/jpeg",
      webp: "image/webp",
      gif: "image/gif",
      bmp: "image/bmp",
    };
    const items = mediaRaw.map((m, i) => ({ key: i, buf: m.data, mime: IMAGE_MIME[m.ext] ?? "image/png" }));
    const captions = await transcribeBitmaps(items, "caption", progress);
    mediaRaw.forEach((m, i) => {
      media.push({ page: m.page, ext: m.ext, buf: m.data, caption: captions.get(i) ?? "" });
    });
  }
  return { pages, media };
}

/** 按扩展名解析课件：PDF（含扫描页 OCR）与 PPTX 系（文字 + 媒体图说）；不支持的扩展名抛可展示错误 */
export async function ingestCourseware(buf: Buffer, ext: string, progress: IngestProgress = {}): Promise<IngestResult> {
  const e = ext.toLowerCase();
  if (!INGESTABLE_EXTS.has(e)) {
    throw new Error(`${e ? e.toUpperCase() : "该类型"} 课件暂不支持生成复习文档（支持 PDF / PPTX）`);
  }
  const result = e === "pdf" ? await ingestPdf(buf, progress) : await ingestPptx(buf, progress);
  // 全文上限（目录步注入用）：超长截断，目录步按前段规划
  const overflow = result.pages.reduce((n, p) => n + p.text.length, 0);
  if (overflow > 200_000) {
    let used = 0;
    for (const p of result.pages) {
      if (used + p.text.length > 200_000) p.text = "";
      else used += p.text.length;
    }
  }
  return result;
}
