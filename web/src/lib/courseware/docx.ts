import "server-only";

import crypto from "node:crypto";

import JSZip from "jszip";

import { figureMarkdown } from "@/features/courses/md";
import { uniqueName } from "@/lib/files/unique-name";

/**
 * DOCX / DOCM → Markdown（结构化并入用）：直读 word/document.xml 的段落与标题样式，
 * 表格转 GFM、编号段落转列表、内嵌图片经 rels 解析字节后以 Markdown 引用内联。
 * 加密文档（OLE2 容器）与解压失败抛可展示错误。
 */

export type DocxImage = { name: string; ext: string; buf: Buffer };

const OLE2_MAGIC = 0xd0cf11e0;

const XML_ENTITIES: Record<string, string> = { "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'", "&amp;": "&" };
const decodeXml = (s: string) => s.replace(/&(?:lt|gt|quot|apos|amp);/g, (m) => XML_ENTITIES[m]);

/** 标题样式：styleId（Heading1…，各语言 Word 的内置标题 styleId 稳定）或 outlineLvl 0-5 */
function headingLevel(pXml: string): number | null {
  const style = /<w:pStyle[^>]*w:val="(?:Heading|heading)([1-6])"/.exec(pXml);
  if (style) return Number(style[1]);
  const lvl = /<w:outlineLvl[^>]*w:val="([0-5])"/.exec(pXml);
  return lvl ? Number(lvl[1]) + 1 : null;
}

const paragraphText = (pXml: string) =>
  decodeXml(
    (pXml.match(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g) ?? [])
      .map((t) => t.replace(/<\/?w:t[^>]*>/g, ""))
      .join(""),
  ).replace(/\s+/g, " ").trim();

/** 把 document.xml 拆成顶层块（表格 / 段落按出现顺序）；w:tbl 内的 w:p 不再单列 */
function splitBlocks(xml: string): { kind: "p" | "tbl"; xml: string }[] {
  const out: { kind: "p" | "tbl"; xml: string }[] = [];
  const re = /<w:(tbl|p)[ >][\s\S]*?<\/w:\1>/g;
  let last = 0;
  for (const m of xml.matchAll(re)) {
    if (m.index > last) {
      // 块之间的散落文本忽略（document.xml 里正常为空）
    }
    out.push({ kind: m[1] === "tbl" ? "tbl" : "p", xml: m[0] });
    last = m.index + m[0].length;
  }
  return out;
}

function tableToMarkdown(tblXml: string): string {
  const rows = [...tblXml.matchAll(/<w:tr[ >][\s\S]*?<\/w:tr>/g)].map(
    (r) => [...r[0].matchAll(/<w:tc[ >][\s\S]*?<\/w:tc>/g)].map((c) => paragraphText(c[0]).replace(/\|/g, "\\|") || " "),
  );
  if (rows.length < 2) return "";
  const width = Math.max(...rows.map((r) => r.length));
  const pad = (r: string[]) => [...r, ...Array(width - r.length).fill(" ")];
  const head = pad(rows[0]);
  const sep = Array(width).fill("---");
  return [head, sep, ...rows.slice(1).map(pad)].map((r) => `| ${r.join(" | ")} |`).join("\n");
}

export async function convertDocxToMarkdown(
  buf: Buffer,
  imageBase: string,
  avoidNames?: Iterable<string>,
): Promise<{ md: string; images: DocxImage[] }> {
  if (buf.length >= 8 && buf.readUInt32BE(0) === OLE2_MAGIC) {
    throw new Error("文件已加密或不是有效的 DOCX（旧 .doc 请先另存为 .docx）");
  }
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buf);
  } catch {
    throw new Error("文件已加密，请解除密码后重新上传");
  }
  const docXml = zip.files["word/document.xml"];
  if (!docXml) throw new Error("DOCX 里没有正文（word/document.xml 缺失）");

  // 关系表：rId → media 相对路径
  const rels: Record<string, string> = {};
  const relsXml = zip.files["word/_rels/document.xml.rels"];
  if (relsXml) {
    const xml = await relsXml.async("string");
    for (const m of xml.matchAll(/<Relationship[^>]*Id="([^"]+)"[^>]*Target="([^"]+)"/g)) {
      rels[m[1]] = m[2].replace(/^\//, "").replace(/^\.\.\//, "word/");
    }
  }

  const xml = await docXml.async("string");
  const blocks = splitBlocks(xml);
  const images: DocxImage[] = [];
  const usedNames = new Set<string>([...(avoidNames ?? [])].map((n) => n.toLowerCase()));
  const seenHash = new Set<string>();
  const imageOf = async (pXml: string): Promise<string | null> => {
    const rid = /<a:blip[^>]*r:embed="([^"]+)"/.exec(pXml);
    const vml = /<v:imagedata[^>]*r:id="([^"]+)"/.exec(pXml);
    const target = rels[rid?.[1] ?? vml?.[1] ?? ""];
    if (!target) return null;
    const file = zip.files[target] ?? zip.files[`word/${target.replace(/^media\//, "word/media/")}`];
    if (!file) return null;
    const data = Buffer.from(await file.async("nodebuffer"));
    if (!data.length) return null;
    const hash = crypto.createHash("md5").update(data).digest("hex");
    if (seenHash.has(hash)) return null; // 同图多次引用只落一张
    seenHash.add(hash);
    const ext = (/\.([a-z0-9]+)$/i.exec(target)?.[1] ?? "png").toLowerCase();
    const name = uniqueName(`${imageBase}-图${images.length + 1}.${ext === "jpeg" ? "jpg" : ext}`, usedNames);
    usedNames.add(name.toLowerCase());
    images.push({ name, ext: ext === "jpeg" ? "jpg" : ext, buf: data });
    return name;
  };

  const out: string[] = [];
  for (const block of blocks) {
    if (block.kind === "tbl") {
      const table = tableToMarkdown(block.xml);
      if (table) out.push(table);
      continue;
    }
    const pXml = block.xml;
    const text = paragraphText(pXml);
    const img = await imageOf(pXml);
    if (img) out.push(figureMarkdown(img));
    if (!text) continue;
    const level = headingLevel(pXml);
    if (level) {
      out.push(`${"#".repeat(Math.min(level, 6))} ${text}`);
    } else if (/<w:numPr[ >]/.test(pXml)) {
      out.push(`- ${text}`);
    } else {
      out.push(text);
    }
  }
  return { md: out.join("\n\n").trim(), images };
}
