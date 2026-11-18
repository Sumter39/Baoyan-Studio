/** 文书正文 HTML 片段工具（客户端，依赖 DOMParser）：消毒白名单、纯文本互转、字数、块级 diff。 */

import { diffArrays } from "diff";

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const KEEP_TAGS = new Set([
  "P", "BR", "STRONG", "B", "EM", "I", "U", "S", "BLOCKQUOTE", "UL", "OL", "LI", "H1", "H2", "H3", "SPAN",
]);

/** 是否已是 HTML 片段（旧数据是纯文本，全角空格缩进） */
export function looksLikeDocHtml(text: string): boolean {
  return /<(p|br|div|span|strong|b|em|i|u|s|blockquote|ul|ol|li|h[1-6])\b/i.test(text);
}

/** 块级元素之间的空白文本节点：编辑器 pre-wrap 下会渲染成空行，统一清掉 */
function stripBlockGaps(root: Element): void {
  const BLOCK = new Set(["P", "DIV", "BLOCKQUOTE", "UL", "OL", "LI", "H1", "H2", "H3", "H4", "H5", "H6"]);
  const scan = (parent: Element): void => {
    if ([...parent.children].some((c) => BLOCK.has(c.tagName))) {
      for (const n of [...parent.childNodes]) {
        if (n.nodeType === 3 && !(n.textContent ?? "").trim()) n.remove();
      }
    }
    [...parent.children].forEach(scan);
  };
  scan(root);
}

/** 消毒：剥脚本/媒体，白名单外标签解包保文字，style 只留 text-align（落款右对齐用） */
export function sanitizeDocHtml(html: string): string {
  if (!html.trim()) return "";
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.body
    .querySelectorAll("script, style, iframe, object, embed, link, meta, img, svg, video, audio, input, button, textarea, select, form")
    .forEach((el) => el.remove());
  // div 一律转 p（浏览器回车/粘贴的常见产物），避免解包时把段落并成一坨
  doc.body.querySelectorAll("div").forEach((div) => {
    const p = doc.createElement("p");
    while (div.firstChild) p.appendChild(div.firstChild);
    const style = div.getAttribute("style");
    if (style) p.setAttribute("style", style);
    div.replaceWith(p);
  });
  const clean = (parent: Element): void => {
    for (const el of [...parent.children]) {
      if (!KEEP_TAGS.has(el.tagName)) {
        const frag = doc.createDocumentFragment();
        while (el.firstChild) frag.appendChild(el.firstChild);
        el.replaceWith(frag);
        clean(parent); // 解包上来的子元素仍要从头清一遍
        return;
      }
      for (const attr of [...el.attributes]) {
        if (attr.name === "style" && (el.tagName === "P" || el.tagName === "SPAN")) {
          const align = /text-align\s*:\s*(left|right|center|justify)/i.exec(attr.value)?.[1]?.toLowerCase();
          if (align) el.setAttribute("style", `text-align:${align}`);
          else el.removeAttribute("style");
        } else {
          el.removeAttribute(attr.name);
        }
      }
      clean(el);
    }
  };
  clean(doc.body);
  stripBlockGaps(doc.body);
  return doc.body.innerHTML;
}

/** 纯文本 → 片段：非空行各成一段，段首全角空格原样保留（缩进口径与生成约定一致） */
export function plainToDocHtml(text: string): string {
  return text
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0)
    .map((line) => `<p>${escapeHtml(line)}</p>`)
    .join("");
}

/** 任意内容归一为可渲染片段：HTML 走消毒，纯文本转段落 */
export function toDocHtml(content: string): string {
  return looksLikeDocHtml(content) ? sanitizeDocHtml(content) : plainToDocHtml(content);
}

/** HTML → 纯文本：块级元素断行、压缩空行；旧纯文本原样返回。
    keepLineEndSpaces=true 时不折叠行尾空格（行尾敲的空格也是可见内容） */
export function docPlain(content: string, opts?: { keepLineEndSpaces?: boolean }): string {
  if (!looksLikeDocHtml(content)) return content;
  const doc = new DOMParser().parseFromString(content, "text/html");
  stripBlockGaps(doc.body);
  doc.body
    .querySelectorAll("p, div, br, blockquote, li, tr, h1, h2, h3, h4, h5, h6")
    .forEach((el) => el.after("\n"));
  let text = (doc.body.textContent ?? "").replace(/\r/g, "");
  if (!opts?.keepLineEndSpaces) text = text.replace(/[ \t]+\n/g, "\n");
  return text.replace(/\n{2,}/g, "\n").trim();
}

/** 编辑脏检查用的规范形：消毒 + 空段占位 <br> 归一（<p><br></p> 与 <p></p> 等价）
    + 等价标签归一（b/strong、i/em 渲染相同）。两形相等 ⟺ 肉眼无差：
    文字、空行、加粗/斜体/下划线/删除线、对齐、列表/引用/标题结构都参与比对 */
export function canonDocHtml(html: string): string {
  return sanitizeDocHtml(html)
    .replace(/<b>/g, "<strong>").replace(/<\/b>/g, "</strong>")
    .replace(/<i>/g, "<em>").replace(/<\/i>/g, "</em>")
    .replace(/<(p|li|blockquote|h[1-3])((?:\s[^>]*)?)><br><\/\1>/g, "<$1$2></$1$2>");
}

/** 规范形的顶层块序列（唯一事实源）：脏检查 = 两边序列相等；块级 diff = 两边序列对齐计数。
    旧纯文本内容先包成段落统一走规范形；空段（单独回车）保留为 "<p></p>" 空块——空行也是内容 */
export function canonDocBlocks(content: string): string[] {
  const src = looksLikeDocHtml(content)
    ? content
    : content
        .split(/\r?\n/)
        .map((line) => `<p>${escapeHtml(line)}</p>`)
        .join("");
  const canon = canonDocHtml(src);
  if (!canon) return [];
  const doc = new DOMParser().parseFromString(canon, "text/html");
  return [...doc.body.children].map((el) => el.outerHTML);
}

/** 块级 diff：两边的规范块序列对齐（规范 html 逐块比较——空行、格式差异都算变化） */
export function diffDocBlocks(oldContent: string, newContent: string): { type: "add" | "del" | "ctx"; html: string }[] {
  const seq: { type: "add" | "del" | "ctx"; html: string }[] = [];
  for (const part of diffArrays(canonDocBlocks(oldContent), canonDocBlocks(newContent))) {
    const type = part.added ? "add" : part.removed ? "del" : "ctx";
    for (const html of part.value) seq.push({ type, html });
  }
  return seq;
}

/** 两份正文按规范块序列比较是否有差异（脏检查与「是否记 commit」共用此判定） */
export function canonDocDiffers(a: string, b: string): boolean {
  const x = canonDocBlocks(a);
  const y = canonDocBlocks(b);
  return x.length !== y.length || x.some((t, i) => t !== y[i]);
}

/** 字数：纯文本去空白后的长度（HTML 标签不计） */
export function docWords(content: string): number {
  return docPlain(content).replace(/\s+/g, "").length;
}

/** 流式中的片段修复：截掉未闭合的尾标签，避免半个标签吞掉正文 */
export function trimPartialTag(html: string): string {
  return html.replace(/<[^>]*$/, "");
}

/** 复制正文到剪贴板：优先 Async Clipboard API（text/html + text/plain 双格式）。
 *  该 API 仅安全上下文（https / localhost）可用——局域网 IP 等 http 访问下 navigator.clipboard 整个不存在，
 *  此时退回「隐藏选区 + execCommand('copy')」：浏览器会把选区的 HTML 排版与纯文本一并写入剪贴板。
 *  全部失败返回 false，由调用方提示 */
export async function copyRichDoc(content: string): Promise<boolean> {
  const html = toDocHtml(content);
  const plain = docPlain(content);
  if (typeof navigator.clipboard?.write === "function" && typeof ClipboardItem === "function") {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/html": new Blob([html], { type: "text/html" }),
          "text/plain": new Blob([plain], { type: "text/plain" }),
        }),
      ]);
      return true;
    } catch {}
  }
  if (typeof navigator.clipboard?.writeText === "function") {
    try {
      await navigator.clipboard.writeText(plain);
      return true;
    } catch {}
  }
  try {
    const box = document.createElement("div");
    box.contentEditable = "true";
    box.setAttribute("aria-hidden", "true");
    box.style.position = "fixed";
    box.style.top = "0";
    box.style.left = "0";
    box.style.opacity = "0";
    box.innerHTML = html;
    document.body.appendChild(box);
    const range = document.createRange();
    range.selectNodeContents(box);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
    const ok = document.execCommand("copy");
    sel?.removeAllRanges();
    box.remove();
    return ok;
  } catch {
    return false;
  }
}
