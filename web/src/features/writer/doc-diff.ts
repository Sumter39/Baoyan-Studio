/** 会话字数（服务端落库口径）：去标签、去空白，与前端 docWords 同值。
    块级 diff：客户端用 canonDocBlocks/diffDocBlocks（doc-html.ts，依赖 DOMParser）；
    服务端落库走本文件的 diffDocBlocksServer（受约束 HTML 正则切块，无 DOM 依赖） */

import { diffArrays } from "diff";
import { looksLikeDocHtml as looksLikeHtml } from "@/lib/doc-html";

/** 受约束 HTML → 段落数组：块级标签断行、剥标签、还原实体 */
function htmlParagraphs(html: string): string[] {
  return html
    .replace(/<\/(p|div|blockquote|li|ul|ol|h[1-6])>\s*/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/gi, "\u00a0")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&amp;/gi, "&")
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
}

/** 正文 → 段落数组（HTML 按块断行；旧纯文本按行；空段保留为 ""，段落号含空行）。
    划选引用的「第 N 段」定位也用它——采集与解析同源 */
export function contentParagraphs(content: string): string[] {
  return looksLikeHtml(content)
    ? htmlParagraphs(content)
    : content
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
}

/** 字数：去标签、去空白（与前端 docWords 同口径） */
export function statementWords(content: string): number {
  return contentParagraphs(content).join("").replace(/\s+/g, "").length;
}

/** 受约束 HTML 的顶层块提取（服务端版）：正文只允许 p/blockquote/ul/ol 顶层块（输出格式约束），
 *  容器标签优先匹配，块内嵌套的 p/li 随整体消费；块间散落的裸文本按行包段（对齐客户端纯文本口径） */
function topLevelBlocks(html: string): string[] {
  const re = /<(blockquote|ul|ol|p)((?:\s[^>]*)?)>[\s\S]*?<\/\1>/gi;
  const out: string[] = [];
  const pushText = (raw: string) => {
    if (!raw.trim()) return;
    for (const line of raw.split(/\r?\n/)) if (line.trim()) out.push(`<p>${line.trim()}</p>`);
  };
  let idx = 0;
  for (const m of html.matchAll(re)) {
    pushText(html.slice(idx, m.index));
    out.push(m[0]);
    idx = m.index + m[0].length;
  }
  pushText(html.slice(idx));
  return out;
}

/** 块级 diff（服务端落库口径）：与客户端 diffDocBlocks 同构（add/del/ctx 序列），块粒度对齐；
 *  不做消毒/规范形归一——patch 只用于图谱红绿卡展示，模型产物本身即受约束 HTML */
export function diffDocBlocksServer(oldContent: string, newContent: string): { type: "add" | "del" | "ctx"; html: string }[] {
  const seq: { type: "add" | "del" | "ctx"; html: string }[] = [];
  for (const part of diffArrays(topLevelBlocks(oldContent), topLevelBlocks(newContent))) {
    const type = part.added ? "add" : part.removed ? "del" : "ctx";
    for (const html of part.value) seq.push({ type, html });
  }
  return seq;
}
