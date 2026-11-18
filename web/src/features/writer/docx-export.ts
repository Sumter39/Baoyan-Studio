/** 正文 HTML 片段 → 真 .docx（OOXML）下载：把消毒白名单的块/行内结构映射成 Word 段落与字符格式。
 *  正文版式：小四宋体、1.8 倍行距；对齐/加粗/斜体/下划线/删除线/引用/列表都保留。
 *  docx 包在点击下载时动态加载，不进主包。 */

type RunSpec = { text: string; bold?: boolean; italic?: boolean; underline?: boolean; strike?: boolean; size?: number; br?: boolean };
type DocxParagraph = import("docx").Paragraph;

export async function downloadHtmlAsDocx(html: string, filename: string): Promise<void> {
  const { Document, Packer, Paragraph, TextRun, AlignmentType, LineRuleType } = await import("docx");
  const doc = new DOMParser().parseFromString(html, "text/html");

  /** 行内遍历：strong/b→加粗、em/i→斜体、u→下划线、s→删除线、br→换行；span 与其余白名单标签透明解包 */
  const inline = (node: Node, fmt: RunSpec, out: RunSpec[]) => {
    if (node.nodeType === 3) {
      const text = node.textContent ?? "";
      if (text) out.push({ ...fmt, text });
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as Element;
    if (el.tagName === "BR") {
      out.push({ ...fmt, text: "", br: true });
      return;
    }
    const next = { ...fmt };
    const tag = el.tagName;
    if (tag === "STRONG" || tag === "B") next.bold = true;
    else if (tag === "EM" || tag === "I") next.italic = true;
    else if (tag === "U") next.underline = true;
    else if (tag === "S") next.strike = true;
    el.childNodes.forEach((c) => inline(c, next, out));
  };

  const toTextRuns = (runs: RunSpec[]) =>
    runs.map((r) =>
      new TextRun({
        text: r.text,
        bold: r.bold || undefined,
        italics: r.italic || undefined,
        underline: r.underline ? {} : undefined,
        strike: r.strike || undefined,
        size: r.size,
        break: r.br ? 1 : undefined,
      }),
    );

  const alignOf = (el: Element) =>
    /text-align\s*:\s*(left|right|center|justify)/i.exec(el.getAttribute("style") ?? "")?.[1];

  /** 顶层级块（p/h1-3/blockquote/span）→ 一个段落；空段（单独回车）保留为空段——空行也是内容 */
  const blockPara = (el: Element): DocxParagraph => {
    const tag = el.tagName;
    const base: RunSpec = { text: "" };
    if (tag === "H1") { base.bold = true; base.size = 32; }
    if (tag === "H2") { base.bold = true; base.size = 28; }
    if (tag === "H3") base.bold = true;
    const runs: RunSpec[] = [];
    inline(el, base, runs);
    const align = alignOf(el);
    return new Paragraph({
      children: runs.some((r) => r.text || r.br) ? toTextRuns(runs) : [],
      alignment:
        align === "right" ? AlignmentType.RIGHT
        : align === "center" ? AlignmentType.CENTER
        : align === "justify" ? AlignmentType.JUSTIFIED
        : undefined,
      indent: tag === "BLOCKQUOTE" ? { left: 480 } : undefined,
    });
  };

  /** 列表 → 带前缀段（ul 圆点 / ol 计数），li 内嵌套列表续在下一段组，缩进按层级 */
  const listParas = (list: Element, ordered: boolean, level: number): DocxParagraph[] => {
    const out: DocxParagraph[] = [];
    let i = 0;
    for (const li of [...list.children]) {
      if (li.tagName !== "LI") continue;
      i += 1;
      const runs: RunSpec[] = [{ text: ordered ? `${i}. ` : "• " }];
      const nested: DocxParagraph[] = [];
      li.childNodes.forEach((n) => {
        const tag = n.nodeType === 1 ? (n as Element).tagName : "";
        if (tag === "UL" || tag === "OL") {
          nested.push(...listParas(n as Element, tag === "OL", level + 1));
          return;
        }
        inline(n, { text: "" }, runs);
      });
      out.push(
        new Paragraph({
          children: toTextRuns(runs),
          indent: { left: 480 * (level + 1), hanging: 240 },
        }),
      );
      out.push(...nested);
    }
    return out;
  };

  const paras: DocxParagraph[] = [];
  doc.body.childNodes.forEach((n) => {
    if (n.nodeType !== 1) return;
    const el = n as Element;
    const tag = el.tagName;
    if (tag === "UL" || tag === "OL") paras.push(...listParas(el, tag === "OL", 0));
    else paras.push(blockPara(el));
  });

  const word = new Document({
    styles: {
      default: {
        document: {
          run: { font: { ascii: "Times New Roman", hAnsi: "Times New Roman", eastAsia: "SimSun" }, size: 24 },
          paragraph: { spacing: { line: 432, lineRule: LineRuleType.AUTO } },
        },
      },
    },
    sections: [{ children: paras.length ? paras : [new Paragraph({})] }],
  });
  const blob = await Packer.toBlob(word);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}
