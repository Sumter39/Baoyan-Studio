import type { Prisma } from "@prisma/client";
import { applyPatch, structuredPatch } from "diff";
import { figureRefs } from "@/features/courses/md";
import { mdDiffCounts, mdWords } from "@/features/courses/md-diff";

/** 版本动作：upload(上传正文) | generate(对话改写) | save(手动保存) | restore(恢复到此版) | import(课件生成/并入/摘除)；init 仅存量旧链兼容 */
export type CourseVersionAction = "init" | "upload" | "generate" | "save" | "restore" | "import";

/** 检查点策略（git pack 思路）：距上次全量满 CHECKPOINT_EVERY 版、或 patch 体积超过全量六成，改存全量 */
const CHECKPOINT_EVERY = 20;
const PATCH_FULL_RATIO = 0.6;

/** 版本链节点（还原用）：kind=full 时 content 是 md 全文，kind=patch 时是增量 JSON */
export type ChainRow = { id: number; parentId: number | null; kind: string; content: string };

/** 沿父链向上收集 [最近全量 … 目标] 的节点序列（检查点保证最多 CHECKPOINT_EVERY + 1 行） */
export async function loadAncestors(
  tx: Prisma.TransactionClient,
  courseId: number,
  targetId: number | null,
): Promise<ChainRow[]> {
  const chain: ChainRow[] = [];
  let cur = targetId;
  while (cur != null) {
    const row = await tx.learnCourseVersion.findFirst({
      where: { id: cur, courseId },
      select: { id: true, parentId: true, kind: true, content: true },
    });
    if (!row) break;
    chain.unshift(row);
    if (row.kind === "full") break;
    cur = row.parentId;
  }
  return chain;
}

/** 从祖先链还原目标版本的整篇 md：从全量种子起逐个 applyPatch */
export function mdAt(chain: ChainRow[]): string {
  const head = chain[chain.length - 1];
  if (!head || chain[0].kind !== "full") throw new Error("版本链不完整，无法还原");
  let md = chain[0].content;
  for (const row of chain.slice(1)) {
    const applied = applyPatch(md, JSON.parse(row.content));
    if (applied === false || applied == null) throw new Error("版本增量还原失败");
    md = applied;
  }
  return md;
}

/** 上传正文建课即记首版（须在事务里调）：全量根节点，图谱直接显示「上传」 */
export async function recordUploadedCourseVersion(
  tx: Prisma.TransactionClient,
  args: { courseId: number; md: string; chapterHint?: string | null },
): Promise<{ id: number }> {
  return tx.learnCourseVersion.create({
    data: {
      courseId: args.courseId,
      action: "upload",
      content: args.md,
      chapterHint: args.chapterHint ?? null,
      figureNames: JSON.stringify([...figureRefs(args.md)]),
      words: mdWords(args.md),
    },
    select: { id: true },
  });
}

/**
 * 记一版课程 MD（须在事务里调）：链为空时，若改动前已有正文则补一条 upload 全量根；
 * 空正文不造种子，首个真实写入直接成为全量根。之后默认存与父版的 unified diff。
 * 内容无变化不记。
 */
export async function recordCourseVersion(
  tx: Prisma.TransactionClient,
  args: {
    courseId: number;
    prevMd: string;
    nextMd: string;
    action: Exclude<CourseVersionAction, "init" | "upload">;
    messageId?: number | null;
    /** generate/restore 的章标注（图谱行上展示） */
    chapterHint?: string | null;
  },
  ): Promise<{ changed: boolean; id?: number }> {
  if (args.prevMd === args.nextMd) return { changed: false };
  const head = await tx.learnCourseVersion.findFirst({
    where: { courseId: args.courseId },
    orderBy: { id: "desc" },
    select: { id: true },
  });
  let parentId: number | null = null;
  let chain: ChainRow[] = [];
  if (head) {
    parentId = head.id;
    chain = await loadAncestors(tx, args.courseId, head.id);
  } else if (mdWords(args.prevMd) > 0) {
    const seed = await recordUploadedCourseVersion(tx, { courseId: args.courseId, md: args.prevMd });
    parentId = seed.id;
  }
  const baseMd = chain.length ? mdAt(chain) : args.prevMd;
  const counts = mdDiffCounts(baseMd, args.nextMd);
  const patchJson = JSON.stringify({ hunks: structuredPatch("md", "md", baseMd, args.nextMd, "", "", { context: 0 }).hunks });
  // 根节点必须全量；之后 chain = [最近全量, patch×k]，k 满 20 或 patch 超全量六成时改存全量
  const asFull =
    parentId === null || chain.length >= CHECKPOINT_EVERY || patchJson.length > args.nextMd.length * PATCH_FULL_RATIO;
  const row = await tx.learnCourseVersion.create({
    data: {
      courseId: args.courseId,
      action: args.action,
      kind: asFull ? "full" : "patch",
      content: asFull ? args.nextMd : patchJson,
      parentId,
      messageId: args.messageId ?? null,
      chapterHint: args.chapterHint ?? null,
      figureNames: JSON.stringify([...figureRefs(args.nextMd)]),
      words: mdWords(args.nextMd),
      additions: counts.additions,
      deletions: counts.deletions,
    },
  });
  return { changed: true, id: row.id };
}

/** 课程历史占用过的全部插图名（小写）：保存清理的 GC 依据，被任何一版引用过的图都不删盘 */
export async function referencedFigureNames(
  tx: Prisma.TransactionClient,
  courseId: number,
): Promise<Set<string>> {
  const rows = await tx.learnCourseVersion.findMany({ where: { courseId }, select: { figureNames: true } });
  const names = new Set<string>();
  for (const row of rows) for (const n of JSON.parse(row.figureNames) as string[]) names.add(n);
  return names;
}
