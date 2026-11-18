/**
 * 复习 MD → 课程与章节。
 * 约定：# 是课程标题，## 是章（一章一行知识脉络），###/#### 留在章正文里按层级渲染。
 */

export type ParsedChapter = { title: string; content: string };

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
