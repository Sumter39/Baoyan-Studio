import "server-only";

import fs from "node:fs/promises";

import JSZip from "jszip";
import mammoth from "mammoth";
import WordExtractor from "word-extractor";
import { generateText } from "ai";
import * as XLSX from "xlsx";

import { resolveStored } from "@/lib/files/stored-path";
import { modelForFeature } from "@/lib/ai";
import { recordAiUsage } from "@/lib/ai/usage";
import { prisma } from "@/lib/prisma";

/** 单份附件正文注入上限（字符）：一份密排讲义 PDF 全文量级；中文 ≈ 1 字 1 token，
 *  一份吃 5~8 万 token，1024K 上下文下 4 份全满也留有历史/当前稿/输出的余量 */
export const EXTRACT_MAX_CHARS = 80_000;

export type ExtractResult = { text: string; truncated: boolean; empty: boolean };

/** 可提取文字的扩展名（小写）；图片走多模态（toImagePart）不经这里 */
const DOC_EXTS = new Set([
  "docx", "doc", "pdf",
  "xlsx", "xls", "csv", "tsv",
  "pptx",
  "txt", "md", "markdown", "log",
  "json", "xml", "yml", "yaml", "html", "css",
  "js", "mjs", "cjs", "ts", "tsx", "jsx",
  "py", "java", "c", "h", "cpp", "hpp", "cs", "go", "rs", "sql", "sh", "r", "m",
]);

export function isExtractableExt(ext: string): boolean {
  return DOC_EXTS.has(ext.toLowerCase());
}

/** 图片扩展名 → MIME：附件里的图片卡不提文字，读盘转 base64 进多模态 parts */
const IMAGE_MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  bmp: "image/bmp",
  svg: "image/svg+xml",
  avif: "image/avif",
  heic: "image/heic",
};

export function isImageExt(ext: string): boolean {
  return ext.toLowerCase() in IMAGE_MIME;
}

/** 文件字节 → 多模态 image part（data URL）；非图片扩展名返回 null */
export function toImagePart(buf: Buffer, ext: string): { type: "image"; image: string } | null {
  const mime = IMAGE_MIME[ext.toLowerCase()];
  return mime ? { type: "image", image: `data:${mime};base64,${buf.toString("base64")}` } : null;
}

async function extractDocx(buf: Buffer): Promise<string> {
  const { value } = await mammoth.extractRawText({ buffer: buf });
  return value;
}

async function extractDoc(buf: Buffer): Promise<string> {
  const extractor = new WordExtractor();
  const doc = await extractor.extract(buf);
  return doc.getBody();
}

/** PDF 逐页提取：文字层按页收集（供扫描页判定与页码标记） */
type PdfPageText = { page: number; text: string; imageCount: number };

async function loadPdfDoc(buf: Buffer) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({ data: new Uint8Array(buf), useSystemFonts: false });
  const doc = await task.promise;
  return { pdfjs, task, doc };
}

async function extractPdfPages(buf: Buffer): Promise<PdfPageText[]> {
  const { task, doc } = await loadPdfDoc(buf);
  const pages: PdfPageText[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    let line = "";
    const lines: string[] = [];
    for (const item of content.items) {
      if (!("str" in item)) continue;
      line += item.str;
      if (item.hasEOL) {
        lines.push(line);
        line = "";
      }
    }
    if (line) lines.push(line);
    // 内嵌位图计数：文字稀疏页用它与文字量一起判定扫描页
    let imageCount = 0;
    try {
      const { OPS } = await import("pdfjs-dist/legacy/build/pdf.mjs");
      const ops = await page.getOperatorList();
      for (const fn of ops.fnArray) if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject) imageCount++;
    } catch {
      // 操作流取不到就当无图（该页维持文字层结果）
    }
    pages.push({ page: i, text: lines.join("\n"), imageCount });
    page.cleanup();
  }
  await task.destroy();
  return pages;
}

/** 纯 JS 包 BMP 头：pdfjs 抠出的原始像素（GRAYSCALE_1BPP / RGB_24BPP / RGBA_32BPP）转 24 位 BMP，
 *  IMAGE_MIME 已支持 bmp，VL 直接吃；转不了返回 null */
function wrapBmp(img: { width: number; height: number; data?: Uint8Array | Uint8ClampedArray | null }): Buffer | null {
  const { width, height } = img;
  const data = img.data;
  if (!data || width <= 0 || height <= 0 || width > 20000 || height > 20000) return null;
  const rowSize = Math.ceil((width * 3) / 4) * 4;
  const pixelBytes = rowSize * height;
  const out = Buffer.alloc(54 + pixelBytes);
  out.write("BM", 0);
  out.writeUInt32LE(54 + pixelBytes, 2);
  out.writeUInt32LE(54, 10);
  out.writeUInt32LE(40, 14);
  out.writeInt32LE(width, 18);
  out.writeInt32LE(height, 22);
  out.writeUInt16LE(1, 26);
  out.writeUInt16LE(24, 28);
  out.writeUInt32LE(pixelBytes, 34);
  // BMP 自底向上存行，BGR 序
  for (let y = 0; y < height; y++) {
    const srcY = height - 1 - y;
    const rowStart = 54 + y * rowSize;
    for (let x = 0; x < width; x++) {
      const s = srcY * width + x;
      let r: number, g: number, b: number;
      if (data.length === width * height) {
        // 灰度 1BPP/8BPP 展开后的灰度数组
        r = g = b = data[s] ?? 255;
      } else if (data.length === width * height * 3) {
        const o = s * 3;
        r = data[o] ?? 0;
        g = data[o + 1] ?? 0;
        b = data[o + 2] ?? 0;
      } else {
        const o = s * 4;
        const a = (data[o + 3] ?? 255) / 255;
        // alpha 合成到白底（扫描件几乎无透明，兜底即可）
        r = Math.round(255 - a * (255 - (data[o] ?? 255)));
        g = Math.round(255 - a * (255 - (data[o + 1] ?? 255)));
        b = Math.round(255 - a * (255 - (data[o + 2] ?? 255)));
      }
      const d = rowStart + x * 3;
      out[d] = b;
      out[d + 1] = g;
      out[d + 2] = r;
    }
  }
  return out;
}

/** 抠扫描页内嵌位图：getOperatorList 后从 page.objs 取原始像素，每页取最大的一张（整页扫描图） */
async function extractPageBitmaps(buf: Buffer, pageNos: number[]): Promise<Map<number, Buffer>> {
  const out = new Map<number, Buffer>();
  if (!pageNos.length) return out;
  const { pdfjs, task, doc } = await loadPdfDoc(buf);
  try {
    const OPS = (pdfjs as { OPS?: Record<string, number> }).OPS ?? {};
    for (const pageNo of pageNos) {
      const page = await doc.getPage(pageNo);
      try {
        const ops = await page.getOperatorList();
        const ids: (string | number)[] = [];
        const inlines: { width: number; height: number; data: Uint8Array | Uint8ClampedArray }[] = [];
        ops.fnArray.forEach((fn, i) => {
          if (fn === OPS.paintImageXObject) ids.push(ops.argsArray[i][0] as string);
          if (fn === OPS.paintInlineImageXObject) {
            const img = ops.argsArray[i][0] as { width: number; height: number; data: Uint8Array | Uint8ClampedArray };
            inlines.push(img);
          }
        });
        let best: { width: number; height: number; data?: Uint8Array | Uint8ClampedArray | null } | null = inlines.length
          ? inlines.reduce((a, b) => (b.width * b.height > a.width * a.height ? b : a))
          : null;
        for (const id of ids) {
          // 回调式取（未解码完会等解码完再回调；已解码立即回调）
          const obj = await new Promise<{ width: number; height: number; data?: Uint8Array | Uint8ClampedArray } | null>((res) => {
            try {
              const maybe = page.objs.get(String(id), res);
              if (maybe) res(maybe as { width: number; height: number; data?: Uint8Array | Uint8ClampedArray });
            } catch {
              res(null);
            }
          });
          if (obj && (!best || obj.width * obj.height > (best.width || 0) * (best.height || 0))) best = obj;
        }
        if (best && best.width >= 100 && best.height >= 100) {
          const bmp = wrapBmp(best as { width: number; height: number; data?: Uint8Array | Uint8ClampedArray | null });
          if (bmp) out.set(pageNo, bmp);
        }
      } finally {
        page.cleanup();
      }
    }
  } catch {
    // 抠图整体失败：调用方按转写失败退化处理
  } finally {
    await task.destroy();
  }
  return out;
}

const VL_TRANSCRIBE_PROMPT =
  "转写图片中的全部文字：保持原有段落与阅读顺序，公式用 LaTeX，表格转成文本行；不要添加任何解释、评论或总结。图片是书籍/试卷/讲义的扫描页。";
const VL_PAGE_CAP = 20;
const VL_CONCURRENCY = 4;
/** 扫描页判定：文字层 < 50 字符且页内有内嵌位图（纯空白页没有位图，不送 VL） */
const SCANNED_PAGE_MIN_CHARS = 50;

/** VL 逐页转写：并发 4、页数帽 20；模型未分配或单页失败返回空串（不阻塞主流程） */
async function transcribePages(bmps: Map<number, Buffer>): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  if (!bmps.size) return out;
  const mf = await modelForFeature("vision-transcribe");
  if (!mf) {
    console.warn("[vision-transcribe] 未分配模型，扫描件退化按无文字处理");
    return out;
  }
  const pages = [...bmps.keys()].sort((a, b) => a - b).slice(0, VL_PAGE_CAP);
  let cursor = 0;
  const worker = async () => {
    while (cursor < pages.length) {
      const pageNo = pages[cursor++];
      const start = Date.now();
      try {
        const bmp = bmps.get(pageNo)!;
        const result = await generateText({
          model: mf.model,
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: VL_TRANSCRIBE_PROMPT },
                { type: "image", image: `data:image/bmp;base64,${bmp.toString("base64")}` },
              ],
            },
          ],
        });
        void recordAiUsage({
          feature: "vision-transcribe",
          model: mf.id,
          usage: result.usage,
          durationMs: Date.now() - start,
          meta: { page: pageNo },
        });
        out.set(pageNo, result.text.trim());
      } catch {
        out.set(pageNo, "");
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(VL_CONCURRENCY, pages.length) }, worker));
  return out;
}

/** PDF 提取（扫描件走 VL 转写）：每页带「第 N 页」标记（长 PDF 可按页引用）；
 *  文字稀疏且有内嵌位图的页判定为扫描页，抠图发 VL 转写（页数帽 20、并发 4）。
 *  转写失败该页退化无文字；整份转不出来维持 empty 提示。 */
async function extractPdf(buf: Buffer): Promise<string> {
  const pages = await extractPdfPages(buf);
  const scanned = pages
    .filter((p) => p.text.replace(/\s/g, "").length < SCANNED_PAGE_MIN_CHARS && p.imageCount > 0)
    .map((p) => p.page);
  const transcribed = scanned.length ? transcribePages(await extractPageBitmaps(buf, scanned)) : Promise.resolve(new Map<number, string>());
  const texts = await transcribed;
  const parts = pages.map((p) => `第 ${p.page} 页\n${texts.get(p.page) || p.text}`.trimEnd());
  const body = parts.join("\n\n").trim();
  if (!body) return "";
  return texts.size ? `（扫描件，视觉转写）\n\n${body}` : body;
}

async function extractSheet(buf: Buffer): Promise<string> {
  const wb = XLSX.read(buf, { type: "buffer" });
  const parts: string[] = [];
  for (const name of wb.SheetNames) {
    const csv = XLSX.utils.sheet_to_csv(wb.Sheets[name]).trim();
    if (csv) parts.push(`## ${name}\n${csv}`);
  }
  return parts.join("\n\n");
}

const XML_ENTITIES: Record<string, string> = { "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'", "&amp;": "&" };
const decodeXml = (s: string) => s.replace(/&(?:lt|gt|quot|apos|amp);/g, (m) => XML_ENTITIES[m]);

async function extractPptx(buf: Buffer): Promise<string> {
  const zip = await JSZip.loadAsync(buf);
  const slides = Object.keys(zip.files)
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => Number(a.match(/(\d+)\.xml$/)![1]) - Number(b.match(/(\d+)\.xml$/)![1]));
  const pages: string[] = [];
  for (let i = 0; i < slides.length; i++) {
    const xml = await zip.files[slides[i]].async("string");
    // 文本按段落 <a:p> 分行：段内多个 <a:t> run 顺序拼接
    const paras = xml
      .split(/<\/a:p>/)
      .map((chunk) => {
        const runs = chunk.match(/<a:t>([\s\S]*?)<\/a:t>/g) ?? [];
        const text = decodeXml(runs.join("").replace(/<\/?a:t>/g, "")).replace(/\s+/g, " ").trim();
        return text;
      })
      .filter(Boolean);
    if (paras.length) pages.push(`第 ${i + 1} 页\n${paras.join("\n")}`);
  }
  return pages.join("\n\n");
}

/** 按扩展名提取文件正文：超长截断并注明，抽不出文字返回 empty 标记（扫描件），失败抛错（文案直接可展示） */
export async function extractText(buf: Buffer, ext: string): Promise<ExtractResult> {
  const e = ext.toLowerCase();
  if (!DOC_EXTS.has(e)) throw new Error(`${e ? e.toUpperCase() : "未知类型"} 文件暂不支持提取文字`);
  let raw = "";
  try {
    switch (e) {
      case "docx":
        raw = await extractDocx(buf);
        break;
      case "doc":
        raw = await extractDoc(buf);
        break;
      case "pdf":
        raw = await extractPdf(buf);
        break;
      case "xlsx":
      case "xls":
      case "csv":
      case "tsv":
        raw = await extractSheet(buf);
        break;
      case "pptx":
        raw = await extractPptx(buf);
        break;
      default:
        raw = buf.toString("utf8");
        break;
    }
  } catch (err) {
    throw new Error(`文件解析失败：${String(err instanceof Error ? err.message : err).slice(0, 120)}`);
  }
  const text = raw.trim();
  if (!text) return { text: "", truncated: false, empty: true };
  if (text.length <= EXTRACT_MAX_CHARS) return { text, truncated: false, empty: false };
  return {
    text: `${text.slice(0, EXTRACT_MAX_CHARS)}\n\n（正文过长，已截断到前 ${EXTRACT_MAX_CHARS} 字）`,
    truncated: true,
    empty: false,
  };
}

/** 按 id 读库内文件（材料库 / 课件）：storedPath 经 resolveStored 收敛在数据根内，读不到返回 null */
export async function readStoredFile(
  source: "material" | "courseware",
  id: number,
): Promise<{ buf: Buffer; ext: string; name: string } | null> {
  const row =
    source === "material"
      ? await prisma.material.findUnique({ where: { id }, select: { name: true, ext: true, storedPath: true } })
      : await prisma.learnFile.findUnique({ where: { id }, select: { name: true, ext: true, storedPath: true } });
  if (!row?.storedPath) return null;
  const abs = resolveStored(row.storedPath);
  if (!abs) return null;
  try {
    return { buf: await fs.readFile(abs), ext: row.ext.toLowerCase(), name: row.name };
  } catch {
    return null;
  }
}
