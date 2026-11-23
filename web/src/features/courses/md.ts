/**
 * 复习 MD → 课程与章节。
 * 约定：# 是课程标题，## 是章（一章一行知识脉络），###–###### 留在章正文里按层级渲染并进左栏。
 */

export type ParsedChapter = { title: string; content: string };
export type ParsedHeading = { text: string; level: number; index: number; line: number; children: ParsedHeading[] };

/** 编辑器草稿：标题 / 导语 / 章节带源码行号，供左侧大纲跳转 */
export type DraftChapter = {
  id: number;
  title: string;
  content: string;
  /** `##` 标题所在行（1 起） */
  startLine: number;
  headings: ParsedHeading[];
};
export type DraftDoc = { title: string | null; intro: string; chapters: DraftChapter[] };

/** 课程名：取首个 `# ` 一级标题；没有则由调用方回落文件名 */
export function parseMdTitle(md: string): string | null {
  const m = /^#\s+(.+?)\s*$/m.exec(md);
  return m ? m[1].trim() : null;
}

/** 按 `## ` 二级标题切章；正文为两个标题之间的原始行（含 ###/#### 与公式块） */
export function parseChapters(md: string): ParsedChapter[] {
  const chapters: ParsedChapter[] = [];
  let current: ParsedChapter | null = null;
  let inFence = false;
  for (const line of md.split(/\r?\n/)) {
    if (/^\s*```/.test(line)) inFence = !inFence;
    const h = inFence ? null : /^(#{1,6})\s+(.*?)\s*$/.exec(line);
    if (h && h[1].length <= 2) {
      // # 是课程标题不算章；## 才开新章
      current = h[1].length === 2 ? { title: h[2], content: "" } : null;
      if (current) chapters.push(current);
      continue;
    }
    if (current) current.content += `${current.content ? "\n" : ""}${line}`;
  }
  return chapters
    .map((c) => ({ ...c, content: c.content.replace(/^\s+|\s+$/g, "") }))
    .filter((c) => c.title);
}

/** 把第 blockIndex 个章节块（第 blockIndex 个 `## ` 行以下、下一个 `## ` 行之前）的正文替换为 newContent，其余原文不动。
 *  与 parseChapters 同一套围栏感知扫描定位块边界，AI 写章节（write_chapter）落库与回退共用。 */
export function replaceChapterBlockAt(md: string, blockIndex: number, newContent: string): string {
  const lines = md.split(/\r?\n/);
  const starts: number[] = [];
  let inFence = false;
  lines.forEach((line, i) => {
    if (/^\s*```/.test(line)) inFence = !inFence;
    const h = inFence ? null : /^(#{1,6})\s+(.*?)\s*$/.exec(line);
    if (h && h[1].length === 2) starts.push(i);
  });
  if (blockIndex < 0 || blockIndex >= starts.length) throw new Error("章节在正文中定位失败");
  const start = starts[blockIndex];
  const end = blockIndex + 1 < starts.length ? starts[blockIndex + 1] : lines.length;
  const body = newContent.trim();
  return [...lines.slice(0, start + 1), "", body, ...lines.slice(end)].join("\n");
}

/** 图片引用目标解析：尾部 #left/#center/#right 是对齐片段（与文件名无关，无标记=居中），
 *  剩余部分按路径末段 + 解码 + 忽略大小写归一成插图名——预览渲染与保存清理共用这一条规则 */
export function parseFigureDest(src: string): { name: string; align: "left" | "center" | "right" } {
  const tail = src.split("/").pop() ?? "";
  const m = /#(left|center|right)$/i.exec(tail);
  const align = (m?.[1]?.toLowerCase() ?? "center") as "left" | "center" | "right";
  const raw = m ? tail.slice(0, m.index) : tail;
  let name: string;
  try {
    name = decodeURIComponent(raw);
  } catch {
    name = raw;
  }
  return { name: name.toLowerCase(), align };
}

/** 正文里 ![…](目标) 引用到的插图名集合，规则同 parseFigureDest */
export function figureRefs(md: string): Set<string> {
  const refs = new Set<string>();
  for (const m of md.matchAll(/!\[[^\]]*\]\(\s*(?:<([^>]*)>|([^)\s]+))\s*\)/g)) {
    const { name } = parseFigureDest(m[1] ?? m[2] ?? "");
    if (name) refs.add(name);
  }
  return refs;
}

/** 课程导语：`#` 标题之后、第一个 `##` 章节之前的原文（含引用 / 公式），不参与分段 */
export function parseIntro(md: string): string {
  const out: string[] = [];
  let inFence = false;
  let titleSkipped = false;
  for (const line of md.split(/\r?\n/)) {
    if (/^\s*```/.test(line)) inFence = !inFence;
    if (!inFence) {
      const h = /^(#{1,6})\s+/.exec(line);
      if (h) {
        if (h[1].length === 1 && !titleSkipped) {
          titleSkipped = true;
          continue;
        }
        if (h[1].length === 2) break;
      }
    }
    if (titleSkipped) out.push(line);
  }
  return out.join("\n").trim();
}

function treeify(flat: ParsedHeading[]): ParsedHeading[] {
  const roots: ParsedHeading[] = [];
  const stack: ParsedHeading[] = [];
  for (const h of flat) {
    while (stack.length && stack[stack.length - 1].level >= h.level) stack.pop();
    if (stack.length) stack[stack.length - 1].children.push(h);
    else roots.push(h);
    stack.push(h);
  }
  return roots;
}

/** 章内 3–6 级标题树；index 与正文渲染的标题锚点共用同一序号，line 默认按章内容 1 起 */
export function parseHeadings(content: string, lineOffset = 0): ParsedHeading[] {
  const flat: ParsedHeading[] = [];
  let inFence = false;
  content.split(/\r?\n/).forEach((raw, i) => {
    if (/^\s*```/.test(raw)) {
      inFence = !inFence;
      return;
    }
    if (inFence) return;
    const m = /^(#{3,6})\s+(.+?)\s*$/.exec(raw);
    if (m) {
      flat.push({
        text: m[2].replace(/\*\*|`/g, ""),
        level: m[1].length,
        index: flat.length,
        line: lineOffset + i + 1,
        children: [],
      });
    }
  });
  return treeify(flat);
}

export function flattenHeadings(list: ParsedHeading[]): ParsedHeading[] {
  const out: ParsedHeading[] = [];
  for (const h of list) {
    out.push(h);
    out.push(...flattenHeadings(h.children));
  }
  return out;
}

/**
 * 编辑器草稿：与 parseChapters / parseIntro 同口径，额外给出章节起始行与小节行号。
 * 章节 id 用负数序号，避免和数据库章节 id 混淆；渲染锚点仍可正常使用。
 */
export function parseDraft(md: string): DraftDoc {
  let title: string | null = null;
  let introStarted = false;
  let inFence = false;
  const intro: string[] = [];
  const raw: { title: string; startLine: number; lines: string[]; flat: ParsedHeading[] }[] = [];
  let current: (typeof raw)[number] | null = null;

  md.split(/\r?\n/).forEach((line, i) => {
    const lineNo = i + 1;
    if (/^\s*```/.test(line)) inFence = !inFence;
    const h = inFence ? null : /^(#{1,6})\s+(.*?)\s*$/.exec(line);

    if (h) {
      const level = h[1].length;
      if (level === 1) {
        if (!introStarted) {
          introStarted = true;
          title = h[2];
          return;
        }
        // 与 parseChapters 一致：一级标题会中断当前章；首个 ## 之前的则留在导语
        current = null;
        if (raw.length === 0) intro.push(line);
        return;
      }
      if (level === 2) {
        current = { title: h[2], startLine: lineNo, lines: [], flat: [] };
        raw.push(current);
        return;
      }
      if (current) {
        current.flat.push({
          text: h[2].replace(/\*\*|`/g, ""),
          level,
          index: current.flat.length,
          line: lineNo,
          children: [],
        });
      }
    }

    if (!current) {
      if (introStarted && raw.length === 0) intro.push(line);
      return;
    }
    current.lines.push(line);
  });

  return {
    title,
    intro: intro.join("\n").trim(),
    chapters: raw
      .filter((c) => c.title)
      .map((c, i) => ({
        id: -(i + 1),
        title: c.title,
        content: c.lines.join("\n").trim(),
        startLine: c.startLine,
        headings: treeify(c.flat),
      })),
  };
}

export const chapterAnchorPrefix = (chapterId: number) => `chapter-${chapterId}`;
export const chapterAnchor = (chapterId: number, index: number) => `${chapterAnchorPrefix(chapterId)}-h${index}`;
