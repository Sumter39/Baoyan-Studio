/**
 * 保存正文时的章节匹配：标题顺序对齐，尽量保留 LearnChapter id（对话挂在章节上）。
 * - 标题 LCS 对齐的章直接复用；
 * - 两个对齐点之间新旧数量一致时按位置配对，视为改名；
 * - 其余情况新建 / 删除，删除的章由外键级联清掉对话。
 */

import type { Prisma } from "@prisma/client";
import { parseChapters } from "@/features/courses/md";

export type SyncOldChapter = { id: number; title: string };

export type ChapterDiff = {
  /** 新章节下标 → 旧章节 id；null 表示新建 */
  oldIdByNewIndex: (number | null)[];
  /** 需要删除的旧章节 id（保持原顺序） */
  removedIds: number[];
  kept: number;
  created: number;
};

const norm = (title: string) => title.trim().slice(0, 120);

function lcsPairs(a: string[], b: string[]): [number, number][] {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const out: [number, number][] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      out.push([i, j]);
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      i++;
    } else {
      j++;
    }
  }
  return out;
}

export function matchChapters(oldList: SyncOldChapter[], newTitles: string[]): ChapterDiff {
  const a = oldList.map((c) => norm(c.title));
  const b = newTitles.map(norm);
  const pairs = lcsPairs(a, b);
  const oldIdByNewIndex = new Array<number | null>(newTitles.length).fill(null);

  const anchors: [number, number][] = [[-1, -1], ...pairs, [oldList.length, newTitles.length]];
  for (let k = 0; k < anchors.length - 1; k++) {
    const [oa, ob] = anchors[k];
    const [na, nb] = anchors[k + 1];
    const oldSeg: number[] = [];
    const newSeg: number[] = [];
    for (let i = oa + 1; i < na; i++) oldSeg.push(i);
    for (let j = ob + 1; j < nb; j++) newSeg.push(j);
    if (oldSeg.length && oldSeg.length === newSeg.length) {
      // 同段等量：视为改名，保留章节 id 与对话
      newSeg.forEach((j, idx) => {
        oldIdByNewIndex[j] = oldList[oldSeg[idx]].id;
      });
    }
  }
  for (const [i, j] of pairs) oldIdByNewIndex[j] = oldList[i].id;

  const used = new Set(oldIdByNewIndex.filter((id): id is number => id != null));
  const removedIds = oldList.map((c) => c.id).filter((id) => !used.has(id));
  const kept = used.size;
  return { oldIdByNewIndex, removedIds, kept, created: newTitles.length - kept };
}

/** 把章节表同步成 md 解析出的章节（手动保存与整篇恢复共用）：尽量保 id，删除的章由级联清掉对话 */
export async function syncChapters(tx: Prisma.TransactionClient, courseId: number, md: string): Promise<ChapterDiff> {
  const chapters = parseChapters(md);
  const old = await tx.learnChapter.findMany({
    where: { courseId },
    orderBy: { order: "asc" },
    select: { id: true, title: true },
  });
  const diff = matchChapters(old, chapters.map((c) => c.title));
  if (diff.removedIds.length) {
    await tx.learnChapter.deleteMany({ where: { id: { in: diff.removedIds } } });
  }
  for (let i = 0; i < chapters.length; i++) {
    const data = { title: chapters[i].title.slice(0, 120), content: chapters[i].content, order: i };
    const oldId = diff.oldIdByNewIndex[i];
    if (oldId != null) {
      await tx.learnChapter.update({ where: { id: oldId }, data });
    } else {
      await tx.learnChapter.create({ data: { courseId, ...data } });
    }
  }
  return diff;
}
