import "server-only";

import { Prisma } from "@prisma/client";

import { figureRefs, applyRenumberToMappingChapters, parseChapters, renumberChapters, replaceChapterBlockAt, type RenumberReport } from "@/features/courses/md";
import { prisma } from "@/lib/prisma";
import { parseCourseFileMapping, type CourseFileMapping } from "./file-mapping";
import { applyCourseMd, ownerKey, removeStoredFiles, staleMappingFigures, stripOwnedContent, type OwnerMap } from "./mapping-content";
import type { FileSnapshot, ParsedFile, ReviewFrame, StagedSection } from "./review-pipeline";

/**
 * 课件批量的最终提交（队列结束后调用一次，整批共用一个版本、一个生成时间）：
 * 1. 提交前逐个复核成功文件仍在、未被外部替换；被删除 / 替换的转为失败；
 * 2. 与停止竞争同一运行条目的闸门，停止先到则整批放弃；
 * 3. 共享节保护：批次里最终失败的文件保留旧内容，成功方针对同标题的新产物丢弃，其旧引用继续登记；
 * 4. 在一个事务里落正文、章节、版本、meta 与 generatedAt；插图已在写作期直接落库，本事务只登记引用并清理失效旧图。
 */

/** 事务内快照条件不成立：调用方把对应文件标记失败后重算成功集合再提交 */
class RowMismatch extends Error {
  constructor(public readonly fileIds: number[]) {
    super("file rows changed during generation");
  }
}

type FileRow = { courseId: number; kind: string; name: string; ext: string; size: number; storedPath: string; meta: unknown };

/** 文件行与批次快照不一致的原因；一致返回 null */
function snapshotMismatch(cur: FileRow | null, snap: FileSnapshot | undefined, courseId: number): string | null {
  if (!cur) return "课件在生成期间被删除";
  if (!snap || cur.courseId !== courseId || cur.kind !== "courseware") return "课件在生成期间被删除或替换";
  if (
    cur.name !== snap.name ||
    cur.storedPath !== snap.storedPath ||
    cur.ext !== snap.ext ||
    cur.size !== snap.size ||
    JSON.stringify(cur.meta) !== JSON.stringify(snap.meta)
  )
    return "课件在生成期间被替换";
  return null;
}

export async function commitReviewBatch(args: {
  courseId: number;
  courseName: string;
  /** 批次开始时的课程正文（md 条件更新的快照） */
  prevMd: string;
  order: FileSnapshot[];
  snapshots: Map<number, FileSnapshot>;
  parsed: ParsedFile[];
  /** 暂存小节（提交中会被就地裁剪：保护节、失败文件的节） */
  staged: StagedSection[];
  owners: OwnerMap;
  /** 最终失败的文件与原因（提交中会追加） */
  failed: Map<number, { message: string; attempts: number }>;
  warnings: string[];
  signal: AbortSignal;
  onFrame: (f: ReviewFrame) => void;
  beginCommit: () => boolean;
}): Promise<
  | { kind: "stopped" }
  | { kind: "conflict"; message: string }
  | { kind: "done"; committed: boolean; generatedAt?: string; versionId?: number }
> {
  const { signal, onFrame, failed, staged, warnings } = args;
  const nameOf = new Map(args.order.map((r) => [r.id, r.name]));
  const successOf = () => args.parsed.filter((p) => !failed.has(p.fileId));
  const oldMappingOf = (fileId: number) => parseCourseFileMapping(args.snapshots.get(fileId)?.meta);

  const failFile = (fileId: number, message: string, attempts: number) => {
    failed.set(fileId, { message, attempts });
    for (let i = staged.length - 1; i >= 0; i -= 1) if (staged[i].fileId === fileId) staged.splice(i, 1);
    onFrame({ type: "file_error", fileId, message, attempts });
  };

  /** 受保护的归属项 = 最终失败文件的旧映射登记的节 / 整章（它们的旧内容留在正文里） */
  const protectedKeys = () => {
    const keys = new Set<string>();
    for (const id of failed.keys()) {
      const mapping = oldMappingOf(id);
      if (!mapping) continue;
      for (const ch of mapping.chapters) {
        if (ch.sections.length) for (const s of ch.sections) keys.add(ownerKey(ch.title, s));
        else keys.add(ownerKey(ch.title, null));
      }
    }
    return keys;
  };

  const dropProtected = (keys: Set<string>) => {
    for (let i = staged.length - 1; i >= 0; i -= 1) {
      const s = staged[i];
      if (!keys.has(ownerKey(s.chapter, s.title))) continue;
      warnings.push(`「${nameOf.get(s.fileId) ?? s.fileId}」的小节「${s.title}」与其他课件保留的同名小节重复，未写入`);
      staged.splice(i, 1);
    }
  };

  const usedFiguresOf = (p: ParsedFile) => {
    const refs = figureRefs(staged.filter((s) => s.fileId === p.fileId).map((s) => s.body).join("\n"));
    return p.media.filter((m) => refs.has(m.name.toLowerCase()));
  };

  /** 新正文 = 摘掉成功文件旧内容（引用计数保护）+ 按章归并追加暂存小节；没有任何变化时原样返回 prevMd */
  const buildMd = (success: ParsedFile[]) => {
    const successIds = new Set(success.map((p) => p.fileId));
    let md = args.prevMd;
    for (const p of success) {
      const old = oldMappingOf(p.fileId);
      if (old) md = stripOwnedContent(md, old, args.owners, successIds).md;
    }
    const groups = new Map<string, string[]>();
    for (const s of staged) groups.set(s.chapter, [...(groups.get(s.chapter) ?? []), s.body]);
    if (groups.size && !md.trim()) md = `# ${args.courseName}`;
    for (const [title, bodies] of groups) {
      const block = bodies.join("\n\n");
      const idx = parseChapters(md).findIndex((c) => c.title === title);
      if (idx >= 0) md = replaceChapterBlockAt(md, idx, `${parseChapters(md)[idx].content}\n\n${block}`);
      else md = `${md.trimEnd()}\n\n## ${title}\n\n${block}`;
    }
    return { nextMd: md === args.prevMd ? args.prevMd : md.replace(/\n{4,}/g, "\n\n\n").trimEnd() };
  };

  /** 来源映射：本次写入的节 + 仍受保护、继续由本文件登记的旧节；figures = 本文件落库且被正文引用的图 */
  const buildMeta = (p: ParsedFile, keys: Set<string>, report: RenumberReport | null): CourseFileMapping => {
    // 全卷重编号后，映射里的标题必须用新号（摘除按完整标题精确匹配）
    const chapterTitle = (title: string) => {
      if (!report) return title;
      const bare = title.replace(/^\d+(?:\.\d+)*\s+/, "").trim();
      const hit = report.chapters.find((c) => c.bare === bare);
      return hit ? `${hit.no} ${bare}` : title;
    };
    const sectionTitle = (chapter: string, title: string) => {
      if (!report) return title;
      const hit = report.chapters.find((c) => c.bare === chapter.replace(/^\d+(?:\.\d+)*\s+/, "").trim());
      if (!hit) return title;
      const secBare = title.replace(/^\d+(?:\.\d+)+\s+/, "").trim();
      const pos = hit.sections.find((x) => x.bare === secBare);
      return pos ? `${hit.no}.${pos.y} ${secBare}` : title;
    };
    const mapping: CourseFileMapping = { chapters: [], figures: usedFiguresOf(p).map((m) => m.name) };
    const entry = (title: string) => {
      let e = mapping.chapters.find((c) => c.title === title);
      if (!e) {
        e = { title, sections: [] };
        mapping.chapters.push(e);
      }
      return e;
    };
    for (const s of staged) if (s.fileId === p.fileId) entry(chapterTitle(s.chapter)).sections.push(sectionTitle(s.chapter, s.title));
    for (const ch of oldMappingOf(p.fileId)?.chapters ?? []) {
      if (ch.sections.length) {
        const kept = ch.sections.filter((s) => keys.has(ownerKey(ch.title, s)));
        if (kept.length) entry(chapterTitle(ch.title)).sections.push(...kept.map((s) => sectionTitle(ch.title, s)));
      } else if (keys.has(ownerKey(ch.title, null)) && !mapping.chapters.some((c) => c.title === chapterTitle(ch.title))) {
        mapping.chapters.push({ title: chapterTitle(ch.title), sections: [] });
      }
    }
    return mapping;
  };

  let entered = false;

  // 每轮至少剔除一个文件，轮数以文件数为界
  for (let round = 0; round <= args.parsed.length; round += 1) {
    if (signal.aborted) return { kind: "stopped" };

    // 事务外复核：被外部删除 / 替换的文件转为失败，再重算成功集合
    let dropped = false;
    for (const p of successOf()) {
      const cur = await prisma.learnFile.findUnique({ where: { id: p.fileId } });
      const reason = snapshotMismatch(cur, args.snapshots.get(p.fileId), args.courseId);
      if (reason) {
        failFile(p.fileId, reason, 0);
        dropped = true;
      }
    }
    if (dropped) continue;
    const success = successOf();
    if (!success.length) {
      if (entered) onFrame({ type: "tool", phase: "result", name: "batch_commit", detail: "没有可提交的文件", data: { fileIds: [] } });
      return { kind: "done", committed: false };
    }

    if (!entered) {
      if (signal.aborted || !args.beginCommit()) return { kind: "stopped" };
      entered = true;
      onFrame({
        type: "tool",
        phase: "call",
        name: "batch_commit",
        detail: `提交 ${success.length} 个课件`,
        data: { fileIds: success.map((p) => p.fileId) },
      });
    }

    dropProtected(protectedKeys());
    const built = buildMd(success);
    // 全卷连续重编号：压掉章/节跳号（含历史空号、手动删节删章的洞）；混排文档不动
    const report = renumberChapters(built.nextMd);
    const { nextMd } = report ? { nextMd: report.md } : built;

    try {
      const committed = await prisma.$transaction(
        async (tx) => {
          // 课程正文条件更新是事务里第一条语句：既校验快照，也先于后续读写拿到写锁
          const applied = await applyCourseMd(tx, {
            courseId: args.courseId,
            prevMd: args.prevMd,
            nextMd,
            chapterHint: `课件「${success.map((p) => p.name).join("」「")}」`,
          });
          const mismatched: number[] = [];
          for (const p of success) {
            const cur = await tx.learnFile.findUnique({ where: { id: p.fileId } });
            if (snapshotMismatch(cur, args.snapshots.get(p.fileId), args.courseId)) mismatched.push(p.fileId);
          }
          if (mismatched.length) throw new RowMismatch(mismatched);
          const keys = protectedKeys();
          const generatedAt = new Date();
          const metas = new Map(success.map((p) => [p.fileId, buildMeta(p, keys, report)]));
          const stale = await staleMappingFigures(
            tx,
            args.courseId,
            success.flatMap((p) => oldMappingOf(p.fileId)?.figures ?? []),
            nextMd,
          );
          if (stale.length) await tx.learnFile.deleteMany({ where: { id: { in: stale.map((s) => s.id) } } });
          for (const p of success) {
            await tx.learnFile.update({
              where: { id: p.fileId },
              data: { meta: metas.get(p.fileId) as unknown as Prisma.InputJsonValue, generatedAt },
            });
          }
          if (report) {
            // 编号变了，未在本批的其他课件行映射也要同步改写（摘除按完整标题精确匹配）
            const others = await tx.learnFile.findMany({
              where: { courseId: args.courseId, kind: "courseware", id: { notIn: success.map((p) => p.fileId) } },
              select: { id: true, meta: true },
            });
            for (const row of others) {
              const mapping = parseCourseFileMapping(row.meta);
              if (!mapping) continue;
              const rewritten = { ...mapping, chapters: applyRenumberToMappingChapters(mapping.chapters, report) };
              if (JSON.stringify(rewritten) !== JSON.stringify(mapping)) {
                await tx.learnFile.update({ where: { id: row.id }, data: { meta: rewritten as unknown as Prisma.InputJsonValue } });
              }
            }
          }
          return { versionId: applied.versionId, generatedAt, stale };
        },
        { maxWait: 10_000, timeout: 30_000 },
      );

      // 事务已提交：删除本批失效的旧代插图行与磁盘文件（新图已在写作期落库）
      await removeStoredFiles(committed.stale);
      onFrame({
        type: "tool",
        phase: "result",
        name: "batch_commit",
        detail: `已提交 ${success.length} 个课件`,
        data: {
          fileIds: success.map((p) => p.fileId),
          generatedAt: committed.generatedAt.toISOString(),
          versionId: committed.versionId ?? null,
          warnings,
        },
      });
      return { kind: "done", committed: true, generatedAt: committed.generatedAt.toISOString(), versionId: committed.versionId };
    } catch (e) {
      if (e instanceof RowMismatch) {
        // 事务内快照条件不成立：整笔回滚，对应文件转失败后重算成功集合与共享保护再提交
        for (const id of e.fileIds) failFile(id, "课件在生成期间被删除或替换", 0);
        continue;
      }
      if (e instanceof Error && e.message.startsWith("课程正文")) {
        return { kind: "conflict", message: `${e.message}，本次生成结果未写入` };
      }
      throw e;
    }
  }
  throw new Error("提交重试次数超限");
}
