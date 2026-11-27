import "server-only";

import fs from "node:fs/promises";

import type { Prisma } from "@prisma/client";

import { figureRefs, flattenHeadings, parseChapters, parseHeadings, removeChapterBlock, removeChapterSections } from "@/features/courses/md";
import { syncChapters } from "@/features/courses/chapter-sync";
import { recordCourseVersion, referencedFigureNames } from "@/features/courses/versions";
import { resolveStored } from "@/lib/files/stored-path";
import { prisma } from "@/lib/prisma";
import { parseCourseFileMapping, type CourseFileMapping } from "./file-mapping";

/**
 * 课件来源内容的归属与摘除（批量生成的最终提交、同名覆盖共用）：
 * - 归属按（章题, 实际 ### 标题）精确计引用，同一个节可以同时被多个课件登记；
 * - 摘除只释放指定课件的旧引用：仍有其他课件持有的节保留，引用归零才摘；
 * - 整章归属（sections 空，结构化文档并入的历史记录）只有整章再无其他持有者时才连章标题一起摘。
 */

/** 归属键 → 持有它的课件 id 集合；整章归属的节题位为空串 */
export type OwnerMap = Map<string, Set<number>>;

const norm = (s: string) => s.trim();

export const ownerKey = (chapter: string, section: string | null) => `${norm(chapter)}\u0000${section == null ? "" : norm(section)}`;

/** 课程内全部课件映射的引用计数（同一课件重复登记同一节只算一次） */
export function mappingOwners(rows: { id: number; meta: unknown }[]): OwnerMap {
  const owners: OwnerMap = new Map();
  const add = (key: string, id: number) => {
    const set = owners.get(key);
    if (set) set.add(id);
    else owners.set(key, new Set([id]));
  };
  for (const row of rows) {
    const mapping = parseCourseFileMapping(row.meta);
    if (!mapping) continue;
    for (const ch of mapping.chapters) {
      if (ch.sections.length) for (const s of ch.sections) add(ownerKey(ch.title, s), row.id);
      else add(ownerKey(ch.title, null), row.id);
    }
  }
  return owners;
}

/** 某归属项的持有者是否已全部在 released 里（没有任何持有者也视为已释放） */
export const fullyReleased = (owners: OwnerMap, key: string, released: Set<number>) => {
  const holders = owners.get(key);
  return !holders || [...holders].every((id) => released.has(id));
};

/**
 * 纯函数：从正文里摘掉 mapping 中归 released 持有的内容，返回新正文。
 * removed = 实际摘掉的；missed = 映射里有但正文已定位不到的；kept = 仍被其他课件持有而保留的。
 */
export function stripOwnedContent(
  md: string,
  mapping: CourseFileMapping,
  owners: OwnerMap,
  released: Set<number>,
): { md: string; removed: string[]; missed: string[]; kept: string[] } {
  const removed: string[] = [];
  const missed: string[] = [];
  const kept: string[] = [];
  for (const ch of mapping.chapters) {
    const chapterPrefix = `${norm(ch.title)}\u0000`;
    if (ch.sections.length) {
      const gone: string[] = [];
      for (const s of ch.sections) {
        if (fullyReleased(owners, ownerKey(ch.title, s), released)) gone.push(s);
        else kept.push(s);
      }
      if (!gone.length) continue;
      const r = removeChapterSections(md, ch.title, gone);
      md = r.md;
      for (const t of gone) (r.removed.includes(t) ? removed : missed).push(t);
      continue;
    }
    const othersHold = [...owners.keys()].some((k) => k.startsWith(chapterPrefix) && !fullyReleased(owners, k, released));
    if (!othersHold) {
      const r = removeChapterBlock(md, ch.title);
      md = r.md;
      (r.removed ? removed : missed).push(ch.title);
      continue;
    }
    // 整章归属但本章还有其他课件的小节：只摘归 released 的 ### 节，章标题留给仍被持有的小节
    const chapter = parseChapters(md).find((c) => c.title === ch.title);
    const titles = chapter
      ? flattenHeadings(parseHeadings(chapter.content))
          .filter((h) => h.level === 3)
          .map((h) => h.text)
      : [];
    const gone = titles.filter((t) => fullyReleased(owners, ownerKey(ch.title, t), released));
    if (gone.length) md = removeChapterSections(md, ch.title, gone).md;
    removed.push(...gone);
  }
  const touched = removed.length > 0;
  return { md: touched ? md.replace(/\n{4,}/g, "\n\n\n").trimEnd() : md, removed, missed, kept };
}

/**
 * 把新正文写回课程（须在事务内，且作为事务里第一条语句）：md 条件更新同时充当课程正文快照校验——
 * 生成期间正文被别处改过就一行都更新不到，调用方必须整笔回滚。MD 无净变化时只更新同一值，不记版本。
 */
export async function applyCourseMd(
  tx: Prisma.TransactionClient,
  args: { courseId: number; prevMd: string; nextMd: string; chapterHint: string },
): Promise<{ changed: boolean; versionId?: number }> {
  const hit = await tx.learnCourse.updateMany({ where: { id: args.courseId, md: args.prevMd }, data: { md: args.nextMd } });
  if (hit.count !== 1) throw new Error("课程正文在处理期间被修改，请刷新后重试");
  if (args.prevMd === args.nextMd) return { changed: false };
  await syncChapters(tx, args.courseId, args.nextMd);
  const version = await recordCourseVersion(tx, {
    courseId: args.courseId,
    prevMd: args.prevMd,
    nextMd: args.nextMd,
    action: "import",
    chapterHint: args.chapterHint,
  });
  return { changed: true, versionId: version.id };
}

/** 映射插图里可以清掉的：当前正文不引用，且课程全部版本快照也都不引用（恢复旧版不缺图） */
export async function staleMappingFigures(
  tx: Prisma.TransactionClient,
  courseId: number,
  names: string[],
  md: string,
): Promise<{ id: number; storedPath: string }[]> {
  const wanted = new Set(names.map((n) => n.toLowerCase()));
  if (!wanted.size) return [];
  const refs = figureRefs(md);
  const candidates = [...wanted].filter((n) => !refs.has(n));
  if (!candidates.length) return [];
  const protectedNames = await referencedFigureNames(tx, courseId);
  const droppable = new Set(candidates.filter((n) => !protectedNames.has(n)));
  if (!droppable.size) return [];
  const rows = await tx.learnFile.findMany({
    where: { courseId, kind: "figure" },
    select: { id: true, name: true, storedPath: true },
  });
  return rows.filter((r) => droppable.has(r.name.toLowerCase()));
}

/** 事务提交成功后删盘；失败只留下可清理的孤儿文件 */
export async function removeStoredFiles(rows: { storedPath: string }[]): Promise<void> {
  for (const row of rows) {
    const abs = resolveStored(row.storedPath);
    if (abs) await fs.rm(abs, { force: true }).catch(() => null);
  }
}

/**
 * 插图行 GC（引用计数口径与 staleMappingFigures 一致）：课程正文 + 全部版本快照引用过的图名都存活，
 * 其余（生成中止 / 提交回滚 / 崩溃遗留的孤儿）删行并删盘。
 * onlyIds 限定只清这些行（生成运行结束时清自己创建的图）；不传则扫全课程（启动恢复用）。
 */
export async function pruneUnreferencedFigures(courseId: number, onlyIds?: number[]): Promise<number> {
  const course = await prisma.learnCourse.findUnique({ where: { id: courseId }, select: { md: true } });
  const refs = figureRefs(course?.md ?? "");
  const protectedNames = await referencedFigureNames(prisma as unknown as Prisma.TransactionClient, courseId);
  const rows = await prisma.learnFile.findMany({
    where: { courseId, kind: "figure", ...(onlyIds?.length ? { id: { in: onlyIds } } : {}) },
    select: { id: true, name: true, storedPath: true },
  });
  let removed = 0;
  for (const row of rows) {
    if (refs.has(row.name.toLowerCase()) || protectedNames.has(row.name.toLowerCase())) continue;
    await prisma.learnFile.delete({ where: { id: row.id } }).catch(() => null);
    const abs = resolveStored(row.storedPath);
    if (abs) await fs.rm(abs, { force: true }).catch(() => null);
    removed += 1;
  }
  return removed;
}
