import "server-only";

import fs from "node:fs/promises";
import path from "node:path";

import { generateText, streamText, type LanguageModel, type LanguageModelUsage } from "ai";

import { ingestCourseware, type IngestMedia, type IngestPage } from "@/lib/courseware/ingest";
import { convertDocxToMarkdown } from "@/lib/courseware/docx";
import { readStoredFile } from "@/lib/ai/extract";
import { renderAiPrompt, reviewPlanFileOrderRule } from "@/lib/ai/prompts";
import { recordAiUsage } from "@/lib/ai/usage";
import { dataProfile } from "@/lib/data-profile";
import { fileBaseName, NamePool, sanitizeDiskName } from "@/lib/files/unique-name";
import {
  figureMarkdown,
  figureRefs,
  flattenHeadings,
  fileNameOrderKey,
  normalizeDisplayMath,
  parseChapters,
  parseHeadings,
  type ParsedChapter,
} from "@/features/courses/md";
import { prisma } from "@/lib/prisma";
import { parseCourseFileMapping, type CourseFileMapping } from "./file-mapping";
import { mappingOwners, stripOwnedContent, type OwnerMap } from "./mapping-content";
import { commitReviewBatch } from "./batch-commit";
import { pruneUnreferencedFigures } from "./mapping-content";

/**
 * 课件 → 复习文档的批量生成管线（固定多步流水线，非 agent 循环）：
 * 并行读取（每份最多 3 次）→ 一次全局规划（最多 3 次）→ 按选中顺序逐文件、逐节撰写（每节最多 3 次）
 * → 队列结束后统一提交成功文件（batch-commit）。
 * 读取 / 规划 / 撰写只产出内存暂存，不碰正文、章节、版本、meta、generatedAt 和正式插图；
 * 单个文件最终失败只丢弃它自己的暂存产物，其余文件照常提交。
 */

export type ReviewFrame =
  | { type: "tool"; phase: "call" | "result" | "error" | "retry"; name: string; detail?: string; data?: Record<string, unknown> }
  | { type: "artifact"; content: string }
  | { type: "artifact-delta"; delta: string }
  | { type: "batch_start"; fileIds: number[] }
  | { type: "progress"; stage: "parse" | "write"; completed: number; total: number }
  | { type: "file_complete"; fileId: number; sections: number; figures: number }
  | { type: "file_error"; fileId: number; message: string; attempts: number }
  | { type: "figures"; items: { name: string; id: number }[] };

export type FileResult = { fileId: number; ok: boolean; sections: number; figures: number; attempts?: number; error?: string };

export type ReviewOutcome =
  | { kind: "done"; committed: boolean; results: FileResult[]; warnings: string[]; generatedAt?: string; versionId?: number }
  | { kind: "stopped" };

export type PlanSection = { title: string; pages: string; fileId: number };
export type PlanChapter = { title: string; isNew: boolean; sections: PlanSection[] };

export type NamedMedia = IngestMedia & { name: string };
export type ParsedFile = { fileId: number; name: string; pages: IngestPage[]; media: NamedMedia[] };
export type StagedSection = { fileId: number; chapter: string; title: string; body: string };
/** 文件行在批次开始时的快照：提交时比对文件是否被外部删除 / 替换的依据 */
export type FileSnapshot = { id: number; name: string; ext: string; size: number; storedPath: string; meta: unknown };

/** 读取 / 规划 / 单节撰写的尝试上限：首次 + 2 次重试 */
export const MAX_ATTEMPTS = 3;
/** 规划输入的总预算与单文件预算（字符）：多份课件全文进同一次规划，按文件数均摊 */
const PLAN_INPUT_BUDGET = 360_000;
const PLAN_FILE_BUDGET = 160_000;
const NO_TEXT = "课件里没有解析到文字内容（扫描件需要先在 AI 中心给「视觉转写」分配模型）";

/** JSON 容错解析：剥代码围栏，取首个花括号块 */
function parseJsonLoose(raw: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(raw);
  const text = (fenced ? fenced[1] : raw).trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

const isAbort = (e: unknown) =>
  (e as { name?: string } | null)?.name === "AbortError" || (e as { code?: string } | null)?.code === "ABORT_ERR";
const messageOf = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

async function llm(args: {
  model: { id: string; model: LanguageModel };
  system: string;
  prompt: string;
  signal?: AbortSignal;
  meta?: Record<string, unknown>;
  /** 提供时走流式调用，文本块逐段回调（撰写小节的直播增量） */
  onDelta?: (chunk: string) => void;
}): Promise<string> {
  const start = Date.now();
  let callStarted = false;
  let usageRecorded = false;
  const onLanguageModelCallEnd = async ({ usage }: { usage: LanguageModelUsage }) => {
    usageRecorded = true;
    await recordAiUsage({ feature: "course-review", model: args.model.id, usage, durationMs: Date.now() - start, meta: args.meta });
  };
  const usageCallbacks = {
    onLanguageModelCallStart: () => { callStarted = true; },
    onLanguageModelCallEnd,
  };
  try {
    if (args.onDelta) {
      const result = streamText({
        model: args.model.model,
        system: args.system,
        prompt: args.prompt,
        abortSignal: args.signal,
        ...usageCallbacks,
      });
      let text = "";
      for await (const chunk of result.textStream) {
        text += chunk;
        args.onDelta(chunk);
      }
      return text;
    }
    const result = await generateText({
      model: args.model.model,
      system: args.system,
      prompt: args.prompt,
      abortSignal: args.signal,
      ...usageCallbacks,
    });
    return result.text;
  } finally {
    if (callStarted && !usageRecorded) {
      await recordAiUsage({ feature: "course-review", model: args.model.id, durationMs: Date.now() - start, meta: args.meta });
    }
  }
}

/** 页码范围切片："3-5" → 页文字拼接；解析不出或超界按可用页尽力取 */
function pagesSlice(pages: IngestPage[], range: string): string {
  const m = /^\s*(\d+)(?:\s*[-~–]\s*(\d+))?\s*$/.exec(range ?? "");
  const lo = m ? Number(m[1]) : 1;
  const hi = m ? Number(m[2] ?? m[1]) : Number.MAX_SAFE_INTEGER;
  const picked = pages.filter((p) => p.page >= lo && p.page <= hi && p.text);
  return (picked.length ? picked : pages).map((p) => `第 ${p.page} 页\n${p.text}`).join("\n\n").slice(0, 16_000);
}

/** 输出归一：兜底标题（不以 ### 开头时补上），返回正文与实际 ### 标题——映射按实际标题定位 */
function normalizeSection(body: string, fallbackTitle: string): { body: string; title: string } {
  let text = body.trim();
  const fence = /^```(?:markdown|md)?\s*\n([\s\S]*?)\n```$/.exec(text);
  if (fence) text = fence[1].trim();
  // 显示公式与代码围栏归一化（与渲染端同一份实现）：$$ 开闭各独占一行、未闭合救援、multline/eqnarray 转换
  text = normalizeDisplayMath(text);
  // 行内 $ 单数出现必然不配对（多为货币符号或笔误）：整行转义，防止 remark-math 把后续文本吞进公式渲染坏
  text = text
    .split("\n")
    .map((l) => (/^\s*\$\$/.test(l) ? l : (l.match(/\$/g) || []).length % 2 ? l.replace(/\$/g, "\\$") : l))
    .join("\n");
  const m = /^###\s+(.+?)\s*$/m.exec(text);
  if (m) return { body: text, title: m[1].trim().slice(0, 60) };
  return { body: `### ${fallbackTitle}\n\n${text}`, title: fallbackTitle };
}

/** Markdown 文本按 # / ## 标题切块当「页」：与页面型课件共用 {page, text} 形状和页码切片 */
function pagesFromMarkdown(md: string): IngestPage[] {
  const pages: IngestPage[] = [];
  let cur: string[] = [];
  let inFence = false;
  const flush = () => {
    const text = cur.join("\n").trim();
    if (text) pages.push({ page: pages.length + 1, text });
    cur = [];
  };
  for (const line of md.split(/\r?\n/)) {
    if (/^\s*```/.test(line)) inFence = !inFence;
    if (!inFence && /^#{1,2}\s+\S/.test(line)) flush();
    cur.push(line);
  }
  flush();
  return pages;
}

/** 全文上限：超出部分按页截断（与页面型课件的 200k 上限一致） */
function capPages(pages: IngestPage[], cap: number): IngestPage[] {
  let used = 0;
  return pages.map((p) => {
    if (used >= cap) return { ...p, text: "" };
    if (used + p.text.length > cap) {
      const text = p.text.slice(0, cap - used);
      used = cap;
      return { ...p, text };
    }
    used += p.text.length;
    return p;
  });
}

/** 统一课件解析：PDF / PPTX 系提取文字与媒体，DOCX 转 Markdown 与媒体，MD 直接读文本 */
async function parseCoursewareRow(row: FileSnapshot, courseId: number, signal?: AbortSignal): Promise<Omit<ParsedFile, "fileId" | "name">> {
  const stored = await readStoredFile("courseware", row.id);
  if (!stored) throw new Error("课件文件已丢失，无法解析");
  const ext = row.ext.toLowerCase();
  if (ext === "md" || ext === "markdown" || ext === "mdx") {
    return { pages: capPages(pagesFromMarkdown(stored.buf.toString("utf8")), 200_000), media: [] };
  }
  if (ext === "docx" || ext === "docm") {
    const avoidNames = (
      await prisma.learnFile.findMany({ where: { courseId, kind: "figure" }, select: { name: true } })
    ).map((r) => r.name);
    const conv = await convertDocxToMarkdown(stored.buf, fileBaseName(row.name), avoidNames);
    return {
      pages: capPages(pagesFromMarkdown(conv.md), 200_000),
      media: conv.images.map((im) => ({ page: 0, ext: im.ext, buf: im.buf, caption: "", name: im.name })),
    };
  }
  const ingested = await ingestCourseware(stored.buf, ext, { signal });
  return { pages: ingested.pages, media: ingested.media.map((m) => ({ ...m, name: "" })) };
}

type ParseOutcome = { ok: true; file: ParsedFile } | { ok: false; message: string; attempts: number } | null;

/** 单份课件读取：最多 MAX_ATTEMPTS 次；最终失败发 file_error，中止（null）不发失败帧 */
async function parseWithRetries(
  row: FileSnapshot,
  courseId: number,
  ctx: { signal: AbortSignal; onFrame: (f: ReviewFrame) => void },
): Promise<ParseOutcome> {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    ctx.onFrame({
      type: "tool",
      phase: "call",
      name: "parse_courseware",
      detail: row.name,
      data: { fileId: row.id, name: row.name, attempt },
    });
    try {
      const parsed = await parseCoursewareRow(row, courseId, ctx.signal);
      if (ctx.signal.aborted) return null;
      if (!parsed.pages.some((p) => p.text.trim())) throw new Error(NO_TEXT);
      ctx.onFrame({
        type: "tool",
        phase: "result",
        name: "parse_courseware",
        detail: `${parsed.pages.length} 页${parsed.media.length ? ` · ${parsed.media.length} 张插图` : ""}`,
        data: { fileId: row.id, pages: parsed.pages.length, figures: parsed.media.length, ok: true },
      });
      return { ok: true, file: { fileId: row.id, name: row.name, ...parsed } };
    } catch (e) {
      if (isAbort(e) || ctx.signal.aborted) return null;
      const message = messageOf(e, "解析失败");
      if (attempt < MAX_ATTEMPTS) {
        ctx.onFrame({ type: "tool", phase: "retry", name: "parse_courseware", detail: message, data: { fileId: row.id, attempt, message } });
      } else {
        ctx.onFrame({ type: "file_error", fileId: row.id, message, attempts: attempt });
        return { ok: false, message, attempts: attempt };
      }
    }
  }
  return null;
}

/** 规划输出 → 计划：并入目标必须存在于清理后的目录；来源 fileId 不在读取成功集合里的小节丢弃；标题剥掉模型可能自行携带的编号。非法 JSON 返回 null */
function parsePlan(raw: string, outline: ParsedChapter[], parsedIds: Set<number>): PlanChapter[] | null {
  const data = parseJsonLoose(raw);
  if (!data || typeof data !== "object") return null;
  const rawChapters = (data as { chapters?: unknown }).chapters;
  if (!Array.isArray(rawChapters)) return null;
  const stripNum = (t: string) => t.replace(/^\d+(?:\.\d+)*[.、\s]+/, "");
  const plan: PlanChapter[] = [];
  for (const c of rawChapters) {
    if (!c || typeof c !== "object") continue;
    const title = stripNum(String((c as { title?: unknown }).title ?? "").trim()).slice(0, 120);
    const isNew = (c as { isNew?: unknown }).isNew === true;
    const rawSections = (c as { sections?: unknown }).sections;
    const sections: PlanSection[] = [];
    for (const s of Array.isArray(rawSections) ? rawSections : []) {
      if (!s || typeof s !== "object") continue;
      const st = stripNum(String((s as { title?: unknown }).title ?? "").trim()).slice(0, 60);
      const fileId = Number((s as { fileId?: unknown }).fileId);
      if (!st || !Number.isInteger(fileId) || !parsedIds.has(fileId)) continue;
      sections.push({ title: st, pages: String((s as { pages?: unknown }).pages ?? ""), fileId });
    }
    if (!title || !sections.length) continue;
    if (!isNew && !outline.some((ch) => ch.title === title)) continue; // 并入目标不存在：宁缺勿错开重章
    plan.push({ title, isNew, sections });
  }
  return plan;
}

/**
 * 编号（方案 A）：写进标题文本，只到章和节两级；仅在清理后目录为空、或全部章 / 节都已带编号时启用（禁止混排）。
 * 新章 / 新节从「清理后现有目录」和「全部选中文件旧编号」的最大值之后分配：失败文件会保留旧标题，提前给它留出回退空间。
 */
function applyNumbering(
  plan: PlanChapter[],
  outline: ParsedChapter[],
  oldMappings: CourseFileMapping[],
  parsed: ParsedFile[],
  snapshots: ReadonlyMap<number, { meta: unknown }>,
): void {
  const numPrefix = (t: string) => /^(\d+(?:\.\d+)*)\s/.exec(t)?.[1] ?? null;
  const chapterNum = (t: string) => Number(/^(\d+)\s/.exec(t)?.[1] ?? 0);
  const bareTitle = (t: string) => t.replace(/^\d+(?:\.\d+)*\s+/, "");
  const secNums = (titles: string[]) =>
    titles.map(numPrefix).filter((n): n is string => n !== null && n.includes(".")).map((n) => Number(n.split(".")[1]));
  const outlineSecs = (title: string) => {
    const c = outline.find((x) => x.title === title);
    return c ? flattenHeadings(parseHeadings(c.content)).filter((h) => h.level === 3).map((h) => h.text) : [];
  };
  const chapterNums = outline.map((c) => /^(\d+)\s/.exec(c.title)?.[1] ?? null);
  const enabled =
    outline.length === 0 ||
    (chapterNums.every((n) => n !== null) &&
      outline.every((c) => {
        const ns = outlineSecs(c.title).map(numPrefix);
        return ns.length === 0 || ns.every((n) => n !== null && n.includes("."));
      }));
  if (!enabled) return;
  // 摘旧腾空的章号可复用：旧映射里有、影子目录里已不存在的章号，且新章题与旧章题同名、小节来源文件 ⊆ 旧章归属文件时优先复用，
  // 避免成稿跳号（如 1,2,3,5）；归属护栏防住「旧文件写入失败时其旧章仍在成稿里，别的文件新章却拿走同一个号」的撞号
  const freed = new Map<string, { no: number; fileIds: Set<number> }>();
  for (const p of parsed) {
    const old = parseCourseFileMapping(snapshots.get(p.fileId)?.meta);
    if (!old) continue;
    for (const c of old.chapters) {
      const no = /^(\d+)\s/.exec(c.title)?.[1];
      const bare = bareTitle(c.title);
      if (no && !outline.some((o) => o.title === c.title) && !freed.has(bare)) freed.set(bare, { no: Number(no), fileIds: new Set([p.fileId]) });
      else if (no && freed.has(bare)) freed.get(bare)!.fileIds.add(p.fileId);
    }
  }
  let next =
    Math.max(0, ...outline.map((c) => chapterNum(c.title)), ...oldMappings.flatMap((m) => m.chapters.map((c) => chapterNum(c.title)))) + 1;
  for (const p of plan) {
    if (p.isNew) {
      const bare = bareTitle(p.title);
      const hit = freed.get(bare);
      const usable = hit && p.sections.every((s) => hit.fileIds.has(s.fileId));
      const no = usable ? hit!.no : next;
      if (!usable) next += 1;
      else freed.delete(bare);
      p.title = `${no} ${p.title}`;
      p.sections.forEach((s, i) => {
        s.title = `${no}.${i + 1} ${s.title}`;
      });
      continue;
    }
    const chNo = numPrefix(p.title)?.split(".")[0];
    if (!chNo) continue;
    // 新节号接着影子目录里幸存的小节排：本批摘旧的节必被替换，不应占号；失败文件的旧节不参与提交，也不存在撞号
    const maxSec = Math.max(0, ...secNums(outlineSecs(p.title)));
    p.sections.forEach((s, i) => {
      s.title = `${chNo}.${maxSec + i + 1} ${s.title}`;
    });
  }
}

/** 批次累计预览：按撰写顺序拼小节正文，新章首次出现时带上章标题 */
function buildArtifact(staged: StagedSection[], newChapters: Set<string>): string {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const s of staged) {
    if (newChapters.has(s.chapter) && !seen.has(s.chapter)) {
      seen.add(s.chapter);
      out.push(`## ${s.chapter}`);
    }
    out.push(s.body);
  }
  return out.join("\n\n");
}

/** 把正文里对某张图的引用改到新名字（DOCX 转换先写了图名，预留批次名称后跟着改） */
function renameFigureRefs(text: string, from: string, to: string): string {
  return text.split(`(<${from}>)`).join(`(<${to}>)`).split(`(${from})`).join(`(${to})`);
}

/**
 * 插图直接落库：小节写完后把正文实际引用的图立刻写盘（正式名）+ 建行，直播预览立即用真图；
 * 终止 / 失败 / 回滚的遗留由外层 finally 的引用计数清理（pruneUnreferencedFigures）删除。
 */
export async function runReviewBatch(args: {
  courseId: number;
  fileIds: number[];
  model: { id: string; model: LanguageModel };
  signal: AbortSignal;
  onFrame: (f: ReviewFrame) => void;
  /** 进入提交的 CAS（与停止竞争同一运行条目）；返回 false = 停止先到，整批放弃 */
  beginCommit: () => boolean;
}): Promise<ReviewOutcome> {
  const created = { figures: [] as { id: number }[] };
  try {
    return await runReviewBatchInner(args, created);
  } finally {
    if (created.figures.length) {
      // 成功提交：正文 + 新版本快照引用的图保留，其余（失败文件 / 未引用的）删行删盘；停止 / 异常同理
      await pruneUnreferencedFigures(args.courseId, created.figures.map((f) => f.id)).catch(() => null);
    }
  }
}

async function runReviewBatchInner(
  args: {
    courseId: number;
    fileIds: number[];
    model: { id: string; model: LanguageModel };
    signal: AbortSignal;
    onFrame: (f: ReviewFrame) => void;
    beginCommit: () => boolean;
  },
  created: { figures: { id: number }[] },
): Promise<ReviewOutcome> {
  const { signal, onFrame } = args;
  const stopped = (): ReviewOutcome => ({ kind: "stopped" });

  const course = await prisma.learnCourse.findUnique({ where: { id: args.courseId } });
  if (!course) throw new Error("课程不存在");
  const rows = await prisma.learnFile.findMany({
    where: { id: { in: args.fileIds }, courseId: args.courseId, kind: "courseware" },
  });
  const byId = new Map(rows.map((r) => [r.id, r]));
  // 选中顺序即撰写顺序；快照是提交时比对文件行是否被外部改动的依据
  const order: FileSnapshot[] = args.fileIds.flatMap((id) => {
    const r = byId.get(id);
    return r ? [{ id: r.id, name: r.name, ext: r.ext, size: r.size, storedPath: r.storedPath, meta: r.meta }] : [];
  });
  const snapshots = new Map(order.map((r) => [r.id, r]));
  const owners: OwnerMap = mappingOwners(
    await prisma.learnFile.findMany({ where: { courseId: args.courseId, kind: "courseware" }, select: { id: true, meta: true } }),
  );
  const parsed: ParsedFile[] = [];
  const staged: StagedSection[] = [];
  const newChapters = new Set<string>();
  /** fileId → 其暂存小节实际引用的插图名（所有权按创建该图的文件记录） */
  const usedFigures = new Map<number, string[]>();
  const failed = new Map<number, { message: string; attempts: number }>();
  const warnings: string[] = [];

  const syncUsedFigures = () => {
    for (const f of parsed) {
      const refs = figureRefs(staged.filter((s) => s.fileId === f.fileId).map((s) => s.body).join("\n"));
      usedFigures.set(f.fileId, f.media.filter((m) => refs.has(m.name.toLowerCase())).map((m) => m.name));
    }
  };
  const emitArtifact = () => {
    syncUsedFigures();
    onFrame({ type: "artifact", content: buildArtifact(staged, newChapters) });
  };
  const resultsOf = (): FileResult[] =>
    order.map((r) => {
      const fail = failed.get(r.id);
      return fail
        ? { fileId: r.id, ok: false, sections: 0, figures: 0, attempts: fail.attempts, error: fail.message }
        : {
            fileId: r.id,
            ok: true,
            sections: staged.filter((s) => s.fileId === r.id).length,
            figures: (usedFigures.get(r.id) ?? []).length,
          };
    });

  onFrame({ type: "batch_start", fileIds: order.map((r) => r.id) });

  // —— ① 并行读取：全部同时进入解析，每份最多 3 次；读取进度只数成功，分母保留失败文件 ——
  const outcomes = await Promise.all(order.map((row) => parseWithRetries(row, args.courseId, { signal, onFrame })));
  let parsedCount = 0;
  outcomes.forEach((o, i) => {
    if (!o) return; // 中止：不发失败帧
    if (o.ok) {
      parsed.push(o.file);
      parsedCount += 1;
      onFrame({ type: "progress", stage: "parse", completed: parsedCount, total: order.length });
    } else {
      failed.set(order[i].id, { message: o.message, attempts: o.attempts });
    }
  });
  if (signal.aborted) return stopped();
  if (!parsed.length) return { kind: "done", committed: false, results: resultsOf(), warnings };
  // 章序确定性：全部课件名都能取到序号时按它升序排列；有取不到号的（纯名字 / 不规范形式）保持传入顺序，
  // 交给规划模型按学科知识定章序（PLAN_SYSTEM 按此切换文案，plan 返回顺序即章序）
  const fileOrderKnown = parsed.every((f) => fileNameOrderKey(f.name) !== null);
  if (fileOrderKnown) parsed.sort((a, b) => (fileNameOrderKey(a.name) ?? Infinity) - (fileNameOrderKey(b.name) ?? Infinity));

  // 插图预命名：写入前一次性预留本批次名称（与现有插图、同批其他文件的图都不撞名）
  const pool = new NamePool(
    (await prisma.learnFile.findMany({ where: { courseId: args.courseId, kind: "figure" }, select: { name: true } })).map((r) => r.name),
  );
  for (const file of parsed) {
    const base = fileBaseName(file.name);
    const renames: [string, string][] = [];
    file.media = file.media.map((m, i) => {
      const wanted = m.name || `${base}-图${i + 1}.${m.ext}`;
      const name = pool.reserve(wanted);
      if (name !== wanted) renames.push([wanted, name]);
      return { ...m, name };
    });
    for (const [from, to] of renames) file.pages = file.pages.map((p) => ({ ...p, text: renameFigureRefs(p.text, from, to) }));
  }

  // —— ② 一次全局规划：只读「摘旧后的正文」影子（本次读取成功的文件旧内容视为将被替换） ——
  const parsedIds = new Set(parsed.map((p) => p.fileId));
  let shadowMd = course.md;
  const oldMappings: CourseFileMapping[] = [];
  for (const p of parsed) {
    const old = parseCourseFileMapping(snapshots.get(p.fileId)?.meta);
    if (!old) continue;
    oldMappings.push(old);
    shadowMd = stripOwnedContent(shadowMd, old, owners, parsedIds).md;
  }
  const outline = parseChapters(shadowMd);
  const perFile = Math.max(24_000, Math.min(PLAN_FILE_BUDGET, Math.floor(PLAN_INPUT_BUDGET / parsed.length)));
  const corpus = parsed.map((f) => {
    let used = 0;
    const parts: string[] = [];
    for (const p of f.pages) {
      if (!p.text || used >= perFile) continue;
      const chunk = `第 ${p.page} 页\n${p.text}`;
      parts.push(used + chunk.length > perFile ? chunk.slice(0, perFile - used) : chunk);
      used += chunk.length;
    }
    return `〔文件 ${f.fileId}｜${f.name}〕\n${parts.join("\n\n") || "（无文字内容）"}`;
  });
  const outlineText = outline.length
    ? outline
        .map(
          (c) =>
            `## ${c.title}\n${flattenHeadings(parseHeadings(c.content))
              .filter((h) => h.level === 3)
              .map((h) => `  ### ${h.text}`)
              .join("\n")}`,
        )
        .join("\n")
    : "（空文档，还没有章节）";
  const planPrompt = `【现有复习文档章节目录】\n${outlineText}\n\n【课件全文】\n${corpus.join("\n\n")}`;

  let plan: PlanChapter[] | null = null;
  let planError = "";
  for (let attempt = 1; attempt <= MAX_ATTEMPTS && plan === null; attempt += 1) {
    onFrame({
      type: "tool",
      phase: "call",
      name: "plan_review",
      detail: attempt > 1 ? `第 ${attempt} 次尝试` : "规划章节与小节",
      data: { fileIds: [...parsedIds], attempt },
    });
    try {
      const raw = await llm({
        model: args.model,
        system: renderAiPrompt("course-review-plan-system", {
          fileOrderRule: reviewPlanFileOrderRule(fileOrderKnown),
        }),
        prompt: planPrompt,
        signal,
        meta: { step: "plan", courseId: args.courseId, fileIds: [...parsedIds], attempt },
      });
      if (signal.aborted) return stopped();
      const chapters = parsePlan(raw, outline, parsedIds);
      if (chapters === null) throw new Error("规划结果不是合法 JSON");
      // 文件序可靠时按各章小节的最靠前文件序号排序兜底；不可靠时尊重模型的学科顺序（plan 返回顺序即章序）
      if (fileOrderKnown) {
        const filePos = new Map(parsed.map((f, i) => [f.fileId, i]));
        const minPos = (c: PlanChapter) => Math.min(...c.sections.map((s) => filePos.get(s.fileId) ?? Infinity));
        chapters.sort((a, b) => minPos(a) - minPos(b));
      }
      plan = chapters;
    } catch (e) {
      if (isAbort(e) || signal.aborted) return stopped();
      planError = messageOf(e, "规划失败");
      const last = attempt >= MAX_ATTEMPTS;
      onFrame({ type: "tool", phase: last ? "error" : "retry", name: "plan_review", detail: planError, data: { attempt, message: planError } });
    }
  }
  if (signal.aborted) return stopped();
  if (plan === null) throw new Error(`全局规划失败：${planError}`);
  applyNumbering(plan, outline, oldMappings, parsed, snapshots);
  for (const c of plan) if (c.isNew) newChapters.add(c.title);
  const totalSections = plan.reduce((n, c) => n + c.sections.length, 0);
  onFrame({
    type: "tool",
    phase: "result",
    name: "plan_review",
    detail: plan.length ? `${plan.length} 章 ${totalSections} 节` : "空计划：没有值得新增的内容",
    data: { chapters: plan.length, totalSections },
  });
  // 撰写条在规划结果到达后才启用，从 0 重新计数
  onFrame({ type: "progress", stage: "write", completed: 0, total: totalSections });

  // —— ③ 逐文件、逐节撰写：同一文件按全局计划顺序；单节最多 3 次，失败不加进度 ——
  /** 直播预览里已补过章头的章（与 buildArtifact 的拼装对齐，收尾 emitArtifact 权威覆盖） */
  const previewedChapters = new Set<string>();
  const chapterRef = (title: string, isNew: boolean) => {
    const base = isNew ? "" : (outline.find((c) => c.title === title)?.content ?? "");
    const mine = staged.filter((s) => s.chapter === title).map((s) => s.body);
    return [base, ...mine].filter(Boolean).join("\n\n").slice(0, 12_000);
  };
  const figureList = (file: ParsedFile) =>
    file.media.length
      ? `\n可用插图（需要时原样引用整行 Markdown，不需要就不用）：\n${file.media
          .map((f) => `- ${figureMarkdown(f.name, f.caption || "课件插图")}${f.page ? `（第 ${f.page} 页）` : ""}`)
          .join("\n")}`
      : "";

  // 插图直接落库：name(小写) → 行 id；本运行创建的行 id 记入 created，由 finally 的引用计数清理兜底
  // 落库任务后台并行（不阻塞下一节的 LLM 调用），进入提交前统一收口
  const figureTasks: Promise<void>[] = [];
  const figureDir = path.join(dataProfile.uploadRoot, "learn", String(args.courseId));
  const figureRowIds = new Map<string, number>();
  const ensureFigureRows = async (file: ParsedFile, body: string) => {
    const refs = figureRefs(body);
    const wanted = file.media.filter((m) => refs.has(m.name.toLowerCase()) && !figureRowIds.has(m.name.toLowerCase()));
    if (!wanted.length) return;
    await fs.mkdir(figureDir, { recursive: true });
    for (const m of wanted) {
      const diskName = `${Date.now()}_${figureRowIds.size}_${sanitizeDiskName(m.name)}`;
      const storedPath = `learn/${args.courseId}/${diskName}`;
      await fs.writeFile(path.join(figureDir, diskName), m.buf);
      const row = await prisma.learnFile.create({
        data: { courseId: args.courseId, name: m.name, ext: m.ext, size: m.buf.length, storedPath, kind: "figure" },
      });
      figureRowIds.set(m.name.toLowerCase(), row.id);
      created.figures.push({ id: row.id });
      onFrame({ type: "figures", items: [{ name: m.name, id: row.id }] });
    }
  };

  for (const file of parsed) {
    if (signal.aborted) return stopped();
    const sections = plan.flatMap((c) =>
      c.sections.filter((s) => s.fileId === file.fileId).map((s) => ({ chapter: c.title, isNew: c.isNew, ...s })),
    );
    if (!sections.length) continue;
    const mine: StagedSection[] = [];
    let fileError: string | null = null;
    for (const sec of sections) {
      if (signal.aborted) return stopped();
      // 直播增量先行补齐与 buildArtifact 一致的拼接头（新章章头 / 节间空行），小节收尾 emitArtifact 用权威版本覆盖
      const lead = (staged.length ? "\n\n" : "") + (sec.isNew && !previewedChapters.has(sec.chapter) ? `## ${sec.chapter}\n\n` : "");
      if (lead) onFrame({ type: "artifact-delta", delta: lead });
      if (sec.isNew) previewedChapters.add(sec.chapter);
      let written: { body: string; title: string } | null = null;
      for (let attempt = 1; attempt <= MAX_ATTEMPTS && !written; attempt += 1) {
        onFrame({
          type: "tool",
          phase: "call",
          name: "write_section",
          detail: sec.title,
          data: { fileId: file.fileId, section: sec.title, totalSections, attempt },
        });
        try {
          const raw = await llm({
            model: args.model,
            system: renderAiPrompt("course-review-write-system"),
            prompt: `【小节题】${sec.title}\n\n【课件片段】\n${pagesSlice(file.pages, sec.pages)}\n\n【现有章节内容（重叠知识点不要重复展开）】\n## ${sec.chapter}\n${chapterRef(sec.chapter, sec.isNew)}${figureList(file)}`,
            signal,
            meta: { step: "write", courseId: args.courseId, fileId: file.fileId, section: sec.title, attempt },
            onDelta: (chunk) => onFrame({ type: "artifact-delta", delta: chunk }),
          });
          if (signal.aborted) return stopped();
          written = normalizeSection(raw, sec.title);
        } catch (e) {
          if (isAbort(e) || signal.aborted) return stopped();
          const message = messageOf(e, "撰写失败");
          if (attempt < MAX_ATTEMPTS) {
            onFrame({ type: "tool", phase: "retry", name: "write_section", detail: message, data: { fileId: file.fileId, section: sec.title, attempt, message } });
          } else {
            fileError = `小节「${sec.title}」撰写失败：${message}`;
          }
        }
      }
      if (!written) break;
      const item: StagedSection = { fileId: file.fileId, chapter: sec.chapter, title: written.title, body: written.body };
      staged.push(item);
      mine.push(item);
      figureTasks.push(ensureFigureRows(file, written.body).catch(() => {}));
      emitArtifact();
      onFrame({
        type: "tool",
        phase: "result",
        name: "write_section",
        data: { fileId: file.fileId, section: written.title, writtenSections: staged.length, characters: written.body.length },
      });
      onFrame({ type: "progress", stage: "write", completed: staged.length, total: totalSections });
    }
    if (fileError) {
      // 该文件的暂存产物全部丢弃并回退进度，其余文件照常
      for (const s of mine) staged.splice(staged.indexOf(s), 1);
      failed.set(file.fileId, { message: fileError, attempts: MAX_ATTEMPTS });
      onFrame({ type: "file_error", fileId: file.fileId, message: fileError, attempts: MAX_ATTEMPTS });
      emitArtifact();
      onFrame({ type: "progress", stage: "write", completed: staged.length, total: totalSections });
      continue;
    }
    emitArtifact();
    onFrame({
      type: "file_complete",
      fileId: file.fileId,
      sections: mine.length,
      figures: (usedFigures.get(file.fileId) ?? []).length,
    });
  }

  // —— ④ 队列结束，统一提交 ——
  if (signal.aborted) return stopped();
  await Promise.all(figureTasks);
  const commit = await commitReviewBatch({
    courseId: args.courseId,
    courseName: course.name,
    prevMd: course.md,
    order,
    snapshots,
    parsed,
    staged,
    owners,
    failed,
    warnings,
    signal,
    onFrame,
    beginCommit: args.beginCommit,
  });
  if (commit.kind === "stopped") return stopped();
  if (commit.kind === "conflict") throw new Error(commit.message);
  emitArtifact();
  return { kind: "done", committed: commit.committed, results: resultsOf(), warnings, generatedAt: commit.generatedAt, versionId: commit.versionId };
}
