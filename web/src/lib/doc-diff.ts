/** 会话字数（服务端落库口径）：去标签、去空白，与前端 docWords 同值。
    段落级 diff 已统一由客户端 canonDocBlocks/diffDocBlocks（doc-html.ts）计算并随请求上送，服务端只存不算 */

const looksLikeHtml = (text: string) =>
  /<(p|br|div|span|strong|b|em|i|u|s|blockquote|ul|ol|li|h[1-6])\b/i.test(text);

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
