/**
 * 复习 MD → 课程与章节。
 * 约定：# 是课程标题，## 是章（一章一行知识脉络），###–###### 留在章正文里按层级渲染并进左栏。
 */

export type ParsedChapter = { title: string; content: string };
export type ParsedHeading = { key: string; text: string; level: number; index: number; line: number; children: ParsedHeading[] };

/**
 * 小节身份用于 React key：按「层级 + 标题」生成，同名同级标题再用出现序号区分。
 * 不取 index / line，二者都会随标题重排或前方增删而变化，会让 open / locked 状态复用给别的标题。
 */
function nextHeadingKey(text: string, level: number, counts: Map<string, number>): string {
  const identity = `${level}:${text}`;
  const occurrence = (counts.get(identity) ?? 0) + 1;
  counts.set(identity, occurrence);
  return `${identity}#${occurrence}`;
}

type FlatHeading = Omit<ParsedHeading, "key" | "children">;
type HeadingTree = FlatHeading & { children: HeadingTree[] };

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

/** 定位章标题块：返回 [章标题行, 下一章标题行或文末) 的行区间；## 精确匹配，围栏内不认 */
function locateChapter(lines: string[], chapterTitle: string): { start: number; end: number } | null {
  let inFence = false;
  let start = -1;
  let end = lines.length;
  lines.forEach((line, i) => {
    if (/^\s*```/.test(line)) inFence = !inFence;
    if (inFence) return;
    const h = /^(#{1,6})\s+(.*?)\s*$/.exec(line);
    if (!h) return;
    if (start < 0) {
      if (h[1].length === 2 && h[2].trim() === chapterTitle.trim()) start = i;
    } else if (h[1].length <= 2 && end === lines.length) {
      end = i;
    }
  });
  return start < 0 ? null : { start, end };
}

/**
 * 从指定章摘除一组 ### 节（围栏感知块级手术，删除课件来源映射专用）：
 * 节题按标题行精确匹配（找不到的跳过）；摘空的章连章标题一起删；全部章节摘空后只剩课程标题。
 * 返回新 MD 与实际摘除的节题清单。
 */
export function removeChapterSections(md: string, chapterTitle: string, sectionTitles: string[]): { md: string; removed: string[] } {
  const lines = md.split(/\r?\n/);
  const want = new Set(sectionTitles.map((s) => s.trim()).filter(Boolean));
  const hit = locateChapter(lines, chapterTitle);
  if (!hit) return { md, removed: [] };
  const chapterStart = hit.start;
  const chapterEnd = hit.end;
  // 章内扫描 ### 节边界：从节标题行到下一个同级/更高级标题行之前
  const removed: string[] = [];
  const drop: [number, number][] = [];
  let inFence = false;
  let curStart = -1;
  let curLevel = 3;
  let curTitle = "";
  const closeCur = (end: number) => {
    if (curStart >= 0 && want.has(curTitle)) {
      drop.push([curStart, end]);
      removed.push(curTitle);
    }
    curStart = -1;
  };
  for (let i = chapterStart + 1; i < chapterEnd; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) inFence = !inFence;
    if (inFence) continue;
    const h = /^(#{2,6})\s+(.*?)\s*$/.exec(line);
    if (!h) continue;
    if (curStart >= 0 && h[1].length <= curLevel) closeCur(i);
    if (curStart < 0 && h[1].length >= 3) {
      curStart = i;
      curLevel = h[1].length;
      curTitle = h[2].trim();
    }
  }
  closeCur(chapterEnd);

  // 倒序删块；摘空的章连章标题一起删
  for (let i = drop.length - 1; i >= 0; i--) lines.splice(drop[i][0], drop[i][1] - drop[i][0]);
  const chapterEndAfter = chapterStart + 1 + Math.max(0, chapterEnd - chapterStart - 1 - drop.reduce((n, [s, e]) => n + (e - s), 0));
  const rest = lines.slice(chapterStart + 1, chapterEndAfter).join("\n").trim();
  if (!rest) {
    const start = chapterStart;
    lines.splice(start, chapterEndAfter - start);
    // 删除块若让前后形成连续空行，收敛掉一个
    let s2 = start;
    while (s2 > 0 && s2 < lines.length && lines[s2 - 1].trim() === "" && (s2 - 1 > 0 ? lines[s2 - 2].trim() === "" : false)) {
      lines.splice(s2 - 1, 1);
      s2--;
    }
  }
  return { md: lines.join("\n"), removed };
}

/** 整章摘除（结构化文档整章归属的删除用）：连章标题与全部正文一起删，收敛删除处连续空行 */
export function removeChapterBlock(md: string, chapterTitle: string): { md: string; removed: boolean } {
  const lines = md.split(/\r?\n/);
  const hit = locateChapter(lines, chapterTitle);
  if (!hit) return { md, removed: false };
  lines.splice(hit.start, hit.end - hit.start);
  let s = hit.start;
  while (s > 0 && s < lines.length && lines[s - 1].trim() === "" && (s - 1 > 0 ? lines[s - 2].trim() === "" : false)) {
    lines.splice(s - 1, 1);
    s--;
  }
  return { md: lines.join("\n"), removed: true };
}
/** 图片引用目标解析/** 图片引用目标解析：尾部 #left/#center/#right 是对齐片段（与文件名无关，无标记=居中），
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

/** 插图的 Markdown 引用：文件名带空格 / 括号时目标包进尖括号，否则链接会被截断（figureRefs 同样认尖括号形式）。
 *  编辑器插图、DOCX 转换图、课件提取图的引用行都走这一条，重名后缀 ` (2)` 才不会被截断 */
export function figureMarkdown(name: string, alt = ""): string {
  const dest = /[\s()]/.test(name) ? `<${name.replace(/>/g, "")}>` : name;
  return `![${alt.replace(/[[\]]/g, "")}](${dest})`;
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

function treeify(flat: FlatHeading[]): ParsedHeading[] {
  const roots: HeadingTree[] = [];
  const stack: HeadingTree[] = [];
  for (const h of flat) {
    const node: HeadingTree = { ...h, children: [] };
    while (stack.length && stack[stack.length - 1].level >= node.level) stack.pop();
    if (stack.length) stack[stack.length - 1].children.push(node);
    else roots.push(node);
    stack.push(node);
  }
  // key 只在同级兄弟间唯一；按分支分别编号，整棵子树重排时不会因别处同名标题而改名。
  const withKeys = (nodes: HeadingTree[]): ParsedHeading[] => {
    const counts = new Map<string, number>();
    return nodes.map((node) => ({
      ...node,
      key: nextHeadingKey(node.text, node.level, counts),
      children: withKeys(node.children),
    }));
  };
  return withKeys(roots);
}

/** 章内 3–6 级标题树；index 与正文渲染的标题锚点共用同一序号，line 默认按章内容 1 起 */
export function parseHeadings(content: string, lineOffset = 0): ParsedHeading[] {
  const flat: FlatHeading[] = [];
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
  const raw: { title: string; startLine: number; lines: string[]; flat: FlatHeading[] }[] = [];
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

/** 中文数字（一…九十九，含「二十三」式组合）转数值；不认得的返回 null */
export function chineseNumeral(s: string): number | null {
  const d: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  if (s === "十") return 10;
  const m = /^(一|二|三|四|五|六|七|八|九)?十(一|二|三|四|五|六|七|八|九)?$/.exec(s);
  if (m) return (m[1] ? d[m[1]] : 1) * 10 + (m[2] ? d[m[2]] : 0);
  return d[s] ?? null;
}

/** 文件名内嵌序号：优先取 Lec/Lecture/Chapter/Ch/第/讲/课件 字样后的数字（阿拉伯、中文、全角均可），否则取首个数字组；按它排序即课件名顺序。取不到返回 null */
export function fileNameOrderKey(rawName: string): number | null {
  const name = rawName.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 65248));
  const m =
    /\b(?:lec|lecture|chapter|ch)\s*(\d+)/i.exec(name) ??
    /第\s*(\d+)/.exec(name) ??
    /(\d+)\s*(?:讲|章|课件)/.exec(name) ??
    /第\s*([一二三四五六七八九十]+)/.exec(name) ??
    /([一二三四五六七八九十]+)\s*(?:讲|章|课件)/.exec(name) ??
    /(\d+)/.exec(name);
  if (!m) return null;
  const v = chineseNumeral(m[1]);
  if (v !== null) return v;
  return /^\d+$/.test(m[1]) ? Number(m[1]) : null;
}

/** 统计行内未转义的 $$ 个数 */
const countDisplayDollars = (line: string) => (line.match(/(?<!\\)\$\$/g) ?? []).length;

/**
 * 全卷连续重编号：## 章号按出现顺序压成 1..N，章内 ### 节号压成 N.1..N.m。
 * 仅当全部章标题都带数字编号时生效（与生成端 applyNumbering 的启用条件一致，人工混排文档不动）；
 * 手动删节 / 删章造成的跳号、历史代际空号在下一次生成提交时被此函数补齐。
 * 返回的 report 供调用方同步改写课件映射里的带编号标题（映射按完整标题精确匹配，编号变了必须跟着改）；
 * 不适用时返回 null（正文原样、映射不动）。
 */
export type RenumberReport = {
  md: string;
  chapters: { bare: string; no: number; sections: { bare: string; y: number }[] }[];
};

export function renumberChapters(md: string): RenumberReport | null {
  const lines = md.split(/\r?\n/);
  const isFence = (l: string) => /^\s*```/.test(l);
  const chapterStart: number[] = [];
  let inFence = false;
  for (let i = 0; i < lines.length; i += 1) {
    if (isFence(lines[i])) {
      inFence = !inFence;
      continue;
    }
    if (!inFence && /^##\s+/.test(lines[i])) chapterStart.push(i);
  }
  // 混排（任一章不带编号）或没有章：不适用
  if (inFence || !chapterStart.length) return null;
  if (!chapterStart.every((i) => /^##\s+\d+(?:\.\d+)*(?:\s|$)/.test(lines[i]))) return null;

  const out = [...lines];
  const report: RenumberReport = { md, chapters: [] };
  for (let ci = 0; ci < chapterStart.length; ci += 1) {
    const start = chapterStart[ci];
    const end = ci + 1 < chapterStart.length ? chapterStart[ci + 1] : lines.length;
    const no = ci + 1;
    const bare = lines[start].replace(/^##\s+\d+(?:\.\d+)*\s*/, "").trim();
    out[start] = `## ${no} ${bare}`;
    const sections: { bare: string; y: number }[] = [];
    let f = false;
    let y = 0;
    for (let j = start + 1; j < end; j += 1) {
      if (isFence(lines[j])) {
        f = !f;
        continue;
      }
      if (f) continue;
      const m = /^###\s+\d+(?:\.\d+)+\s+/.exec(lines[j]);
      if (!m) continue;
      y += 1;
      const secBare = lines[j].replace(/^###\s+\d+(?:\.\d+)*\s*/, "").trim();
      sections.push({ bare: secBare, y });
      out[j] = `### ${no}.${y} ${secBare}`;
    }
    report.chapters.push({ bare, no, sections });
  }
  report.md = out.join("\n");
  return report;
}

/**
 * 按重编号报告改写一组带编号标题的章 / 节（课件映射的 chapters 结构）。
 * 用裸题匹配新号；映射里有、正文里已不存在的条目原样保留（摘除阶段按“定位不到”处理，不影响本轮）。
 */
export function applyRenumberToMappingChapters(
  chapters: { title: string; sections: string[] }[],
  report: RenumberReport,
): { title: string; sections: string[] }[] {
  return chapters.map((ch) => {
    const bare = ch.title.replace(/^\d+(?:\.\d+)*\s+/, "").trim();
    const hit = report.chapters.find((c) => c.bare === bare);
    if (!hit) return ch;
    const used = new Set<number>();
    const sections = ch.sections.map((s) => {
      const secBare = s.replace(/^\d+(?:\.\d+)+\s+/, "").trim();
      const idx = hit.sections.findIndex((x) => x.bare === secBare && !used.has(x.y));
      if (idx < 0) return s;
      used.add(hit.sections[idx].y);
      return `${hit.no}.${hit.sections[idx].y} ${secBare}`;
    });
    return { title: `${hit.no} ${bare}`, sections };
  });
}

/**
 * 显示公式与代码围栏的鲁棒归一化（渲染端预处理与生成写入端共用）：
 * - $$ 的开与闭各独占一行：闭围栏挂在内容行尾、或开围栏带着内容时，remark-math 会把后续正文吞进公式
 * - $$ 开了没闭：该行按普通文本转义，防止文档尾部全被吞进公式
 * - 孤立的闭围栏（前文没有开围栏）同样转义
 * - 代码围栏没闭合：末尾补一个闭合围栏
 * - KaTeX 不支持的 multline / eqnarray 环境转成等价的 gathered / aligned（eqnarray 的三列 & 收拢成两列）
 */
export function normalizeDisplayMath(md: string): string {
  const lines = md.split(/\r?\n/);
  let fences = 0;
  for (const l of lines) if (/^\s*```/.test(l)) fences += 1;
  if (fences % 2) lines.push("```");

  const out: string[] = [];
  let inFence = false;
  let inMath = false;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      out.push(line);
      continue;
    }
    if (inFence) {
      out.push(line);
      continue;
    }
    const count = countDisplayDollars(line);
    if (inMath) {
      if (/^\s*\$\$\s*$/.test(line)) {
        inMath = false;
        out.push(line);
      } else if (count === 1 && /(?<!\\)\$\$\s*$/.test(line)) {
        // 闭围栏挂在内容行尾：内容单独成行，$$ 独占一行
        const indent = /^\s*/.exec(line)?.[0] ?? "";
        const content = line.replace(/(?<!\\)\$\$\s*$/, "").trim();
        if (content) out.push(`${indent}${content}`);
        out.push(`${indent}$$`);
        inMath = false;
      } else {
        out.push(line);
      }
      continue;
    }
    if (count === 0 || count >= 2 || /^\s*\$\$\s*$/.test(line)) {
      if (count === 1) inMath = true; // 独立围栏行，进入公式块
      out.push(line);
      continue;
    }
    if (/(?<!\\)\$\$\s*$/.test(line)) {
      // 孤立的闭围栏：按普通文本转义
      out.push(line.replace(/(?<!\\)\$\$/g, () => "\\$\\$"));
      continue;
    }
    // 开围栏带着内容（$$xxx）：向后找闭围栏行；找不到就整行转义当普通文本
    let close = -1;
    for (let j = i + 1; j < lines.length; j += 1) {
      const lj = lines[j];
      if (/^\s*```/.test(lj)) break;
      const c = countDisplayDollars(lj);
      if (c >= 2) continue;
      if (c === 1 && /(?<!\\)\$\$\s*$/.test(lj)) close = j;
      break; // 首个单 $$ 行：是闭围栏就采用，否则视为又一个开围栏（当前围栏未闭合）
    }
    if (close < 0) {
      out.push(line.replace(/(?<!\\)\$\$/g, () => "\\$\\$"));
      continue;
    }
    const indent = /^\s*/.exec(line)?.[0] ?? "";
    out.push(`${indent}$$`);
    out.push(`${indent}${line.replace(/^\s*\$\$/, "").trim()}`);
    for (let k = i + 1; k < close; k += 1) out.push(lines[k]);
    const closeIndent = /^\s*/.exec(lines[close])?.[0] ?? "";
    const closeContent = lines[close].replace(/(?<!\\)\$\$\s*$/, "").trim();
    if (closeContent) out.push(`${closeIndent}${closeContent}`);
    out.push(`${closeIndent}$$`);
    i = close;
    continue;
  }

  return out
    .join("\n")
    .split("\n")
    .map((l) => {
      if (/^\s*```/.test(l)) {
        inFence = !inFence;
        return l;
      }
      if (inFence) return l;
      return l
        .replace(/\\begin\{multline\*?\}/g, "\\begin{gathered}")
        .replace(/\\end\{multline\*?\}/g, "\\end{gathered}")
        .replace(/\\begin\{eqnarray\*?\}/g, "\\begin{aligned}")
        .replace(/\\end\{eqnarray\*?\}/g, "\\end{aligned}")
        .replace(/&(\s*=+\s*)&/g, "&$1");
    })
    .join("\n");
}


// ---------- 中文加粗的 CommonMark 边界修补 ----------

/** 零宽空格：不是空白也不是标点，插在分隔符旁只改变 flanking 判定，渲染不显示 */
const ZWSP = "\u200b";

/** CommonMark 的标点集合（ASCII + 通用标点 + 全角/中文标点区），判定分隔符的 flanking 边界 */
function isPunctChar(ch: string | undefined): boolean {
  return (
    !!ch &&
    (/[!-/:-@[-`{-~]/.test(ch) || /[\u2013-\u2026\u3000-\u303f\uff01-\uff0f\uff1a-\uff20\uff3b-\uff40\uff5b-\uff65]/.test(ch))
  );
}

function isWordChar(ch: string | undefined): boolean {
  return !!ch && /\S/.test(ch) && !isPunctChar(ch);
}

/**
 * 规范的 flanking 规则下，`**` 紧贴中文标点会失效：闭侧 `**` 前是标点、后跟普通文字
 * （如 `目标**紧凑（拼接）**拼接`）判「不能闭合」，开侧 `**` 前是文字、后是标点
 * （如 `目标**（拼接）**拼接`）判「不能开启」，星号原样漏出。
 * 修法：按顺序配对 `**`，只在会失败的分隔符旁插入 ZWSP——闭侧插在标点与 `**` 之间，
 * 开侧插在 `**` 与标点之间；插入的字符落在加粗内容里，不显示。代码围栏、`$$` 块与
 * 行内代码不动；奇数长度的 `*` 连续段（`***` 等）意图不明，不碰。
 */
function fixEmphasisSegment(seg: string): string {
  const delims: { pos: number; open: boolean }[] = [];
  let open = true;
  for (let i = 0; i < seg.length; ) {
    if (seg[i] !== "*") {
      i += 1;
      continue;
    }
    let j = i;
    while (j < seg.length && seg[j] === "*") j += 1;
    const run = j - i;
    if (run >= 2 && run % 2 === 0) {
      for (let k = 0; k < run; k += 2) {
        delims.push({ pos: i + k, open });
        open = !open;
      }
    } else {
      open = true; // 奇数段（单 * 斜体 / *** 等）不参与配对，重置
    }
    i = j;
  }
  const inserts = new Set<number>(); // ZWSP 插入位置（在该 index 前插）
  for (const d of delims) {
    const prev = seg[d.pos - 1];
    const next = seg[d.pos + 2];
    if (d.open) {
      if (isPunctChar(next) && isWordChar(prev)) inserts.add(d.pos + 2);
    } else if (isPunctChar(prev) && isWordChar(next)) {
      inserts.add(d.pos);
    }
  }
  if (!inserts.size) return seg;
  let out = seg;
  for (const p of [...inserts].sort((a, b) => b - a)) out = out.slice(0, p) + ZWSP + out.slice(p);
  return out;
}

function fixEmphasisLine(line: string): string {
  return line
    .split(/(`+[^`]*`+)/g)
    .map((part, idx) => (idx % 2 ? part : fixEmphasisSegment(part)))
    .join("");
}

export function normalizeEmphasis(md: string): string {
  const out: string[] = [];
  let inFence = false;
  let inDisplay = false;
  for (const line of md.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      out.push(line);
      continue;
    }
    if (inFence) {
      out.push(line);
      continue;
    }
    if (inDisplay) {
      out.push(line);
      if (/^\s*\$\$\s*$/.test(line)) inDisplay = false;
      continue;
    }
    if (/^\s*\$\$\s*$/.test(line)) {
      inDisplay = true;
      out.push(line);
      continue;
    }
    out.push(fixEmphasisLine(line));
  }
  return out.join("\n");
}