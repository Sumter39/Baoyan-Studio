import { diffArrays } from "diff";

/** MD 块切分（前后端通用，纯函数）：按空行分块，代码围栏整体一块，围栏内空行不切块 */
export function mdBlocks(content: string): string[] {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const blocks: string[] = [];
  let cur: string[] = [];
  let fence: string | null = null;
  const flush = () => {
    const text = cur.join("\n").trim();
    if (text) blocks.push(text);
    cur = [];
  };
  for (const line of lines) {
    const m = /^\s*(`{3,}|~{3,})/.exec(line);
    if (fence) {
      cur.push(line);
      if (m && line.trim().startsWith(fence)) fence = null;
      continue;
    }
    if (m) {
      flush();
      fence = m[1][0].repeat(3);
      cur.push(line);
      continue;
    }
    if (line.trim() === "") {
      flush();
      continue;
    }
    cur.push(line);
  }
  flush();
  return blocks;
}

/** 块级 diff：上一版 → 这一版（add=新增块，del=删除块，ctx=不变块） */
export function diffMdBlocks(oldContent: string, newContent: string): { type: "add" | "del" | "ctx"; text: string }[] {
  const seq: { type: "add" | "del" | "ctx"; text: string }[] = [];
  for (const part of diffArrays(mdBlocks(oldContent), mdBlocks(newContent))) {
    const type = part.added ? "add" : part.removed ? "del" : "ctx";
    for (const text of part.value) seq.push({ type, text });
  }
  return seq;
}

/** 与上一版相比的增删块数（版本行的 +N −M 统计口径，与文书产出卡/图谱一致：按块计，不按行） */
export function mdDiffCounts(oldContent: string, newContent: string): { additions: number; deletions: number } {
  let additions = 0;
  let deletions = 0;
  for (const b of diffMdBlocks(oldContent, newContent)) {
    if (b.type === "add") additions += 1;
    else if (b.type === "del") deletions += 1;
  }
  return { additions, deletions };
}

/** 版本行的字数口径：非空白字符数 */
export function mdWords(content: string): number {
  return content.replace(/\s+/g, "").length;
}
