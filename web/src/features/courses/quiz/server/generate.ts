import "server-only";

import { generateText, type LanguageModelUsage } from "ai";

import { modelForFeature } from "@/lib/ai";
import { toImagePart } from "@/lib/ai/extract";
import { quizImportChapterTitleList, renderAiPrompt } from "@/lib/ai/prompts";
import { recordAiUsage } from "@/lib/ai/usage";
import { prisma } from "@/lib/prisma";
import { insertDrafts, validateDrafts } from "./questions";
import type { QuestionType, QuizDraftQuestion } from "../types";

/** 单次生成上限（对齐计划：一次最多 10 题） */
export const MAX_GENERATE = 10;
const MAX_CHAPTER_CHARS = 40_000;
const MAX_IMPORT_CHARS = 120_000;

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

async function callModel(params: {
  system: string;
  prompt: string;
  feature: "course-quiz";
  meta?: Record<string, unknown>;
}): Promise<string> {
  const mf = await modelForFeature(params.feature);
  if (!mf) throw new Error("请先在 AI 中心给「习题生成」分配模型");
  const start = Date.now();
  let usageRecorded = false;
  const { text } = await generateText({
    model: mf.model,
    system: params.system,
    prompt: params.prompt,
    onLanguageModelCallEnd: async ({ usage }: { usage: LanguageModelUsage }) => {
      usageRecorded = true;
      await recordAiUsage({
        feature: params.feature,
        model: mf.id,
        usage,
        durationMs: Date.now() - start,
        meta: params.meta,
      });
    },
  });
  if (!usageRecorded) {
    await recordAiUsage({ feature: params.feature, model: mf.id, durationMs: Date.now() - start, meta: params.meta });
  }
  return text;
}

/** 视觉转写单张图片（导入 png 用） */
async function transcribeImage(buf: Buffer, ext: string): Promise<string> {
  const part = toImagePart(buf, ext);
  if (!part) throw new Error("图片读取失败");
  const mf = await modelForFeature("vision-transcribe");
  if (!mf) throw new Error("导入图片需要先在 AI 中心给「视觉转写」分配模型");
  const start = Date.now();
  const { text } = await generateText({
    model: mf.model,
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: renderAiPrompt("vision-quiz-image-transcribe") },
          part,
        ],
      },
    ],
    onLanguageModelCallEnd: async ({ usage }: { usage: LanguageModelUsage }) => {
      await recordAiUsage({ feature: "vision-transcribe", model: mf.id, usage, durationMs: Date.now() - start });
    },
  });
  return text.trim();
}

export type GenerateInput = {
  courseId: number;
  chapterId: number;
  count: number;
  types?: QuestionType[];
  difficulty?: number;
  focus?: string;
  sourceRunId?: string | null;
  sourceThreadId?: number | null;
};

/**
 * 按章生成题目：读正文 → 一次 JSON 输出 → 校验（失败带错误重试一次）→ fingerprint 去重落库。
 * 章节正文不足 200 字直接报错；模型未分配报明确引导。
 */
export async function generateQuizForChapter(input: GenerateInput) {
  const chapter = await prisma.learnChapter.findFirst({
    where: { id: input.chapterId, courseId: input.courseId },
    include: { course: { select: { name: true } } },
  });
  if (!chapter) throw new Error("章节不存在");
  const content = chapter.content.trim();
  if (content.replace(/\s+/g, "").length < 200) throw new Error("本章内容不足 200 字，先补充正文再出题");

  const count = Math.min(MAX_GENERATE, Math.max(1, Math.round(input.count || 5)));
  const existing = await prisma.learnQuestion.findMany({
    where: { courseId: input.courseId, chapterId: chapter.id, status: { in: ["active", "stale"] } },
    select: { stem: true },
    take: 60,
  });
  const typeHint = input.types?.length
    ? `题型只用：${input.types.map((t) => ({ single: "单选", multiple: "多选", judge: "判断", fill: "填空" })[t]).join("、")}。`
    : "题型在单选 / 判断之间分配。";
  const prompt = [
    `课程：${chapter.course.name}`,
    `章节：${chapter.title}`,
    `出题数量：${count} 道。`,
    typeHint,
    input.difficulty ? `难度：${input.difficulty}（1 易 2 中 3 难）。` : "",
    input.focus ? `聚焦知识点：${input.focus.slice(0, 200)}。` : "",
    existing.length ? `已有题干（避免重复）：\n${existing.map((q) => `- ${q.stem.slice(0, 80)}`).join("\n")}` : "",
    `章节正文：\n${content.slice(0, MAX_CHAPTER_CHARS)}`,
  ]
    .filter(Boolean)
    .join("\n\n");

  let errors: string[] = [];
  let drafts: QuizDraftQuestion[] = [];
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const retryNote = errors.length ? `\n\n上一轮不合格：\n${errors.slice(0, 8).join("\n")}\n请修正后重新输出完整 JSON。` : "";
    const raw = await callModel({
      system: renderAiPrompt("course-quiz-generate-system"),
      prompt: prompt + retryNote,
      feature: "course-quiz",
      meta: { courseId: input.courseId, chapterId: chapter.id, count },
    });
    const parsed = parseJsonLoose(raw);
    const validated = validateDrafts(parsed, content);
    drafts = validated.drafts;
    errors = validated.errors;
    if (drafts.length) break;
  }
  if (!drafts.length) throw new Error(errors[0] ?? "这次没生成出合格题目，请重试");

  const picked = drafts.slice(0, count);
  const { addedIds, skipped } = await insertDrafts({
    courseId: input.courseId,
    chapterId: chapter.id,
    chapterTitle: chapter.title,
    drafts: picked,
    source: "ai",
    sourceRunId: input.sourceRunId ?? null,
    sourceThreadId: input.sourceThreadId ?? null,
  });
  return { added: addedIds.length, skipped: skipped + (drafts.length - picked.length), questionIds: addedIds, chapterTitle: chapter.title };
}

/** 导入资料 → 草稿（不落库）：调用方负责把文件抽成文本 */
export async function parseImportDrafts(params: { courseId: number; text: string }): Promise<{
  drafts: QuizDraftQuestion[];
  errors: string[];
  truncated: boolean;
}> {
  const chapters = await prisma.learnChapter.findMany({
    where: { courseId: params.courseId },
    orderBy: { order: "asc" },
    select: { id: true, title: true },
  });
  const full = params.text.trim();
  if (full.replace(/\s+/g, "").length < 20) throw new Error("内容太短，先放点资料再整理");
  const truncated = full.length > MAX_IMPORT_CHARS;
  const text = full.slice(0, MAX_IMPORT_CHARS);

  let errors: string[] = [];
  let drafts: QuizDraftQuestion[] = [];
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const retryNote = errors.length ? `\n\n上一轮不合格：\n${errors.slice(0, 8).join("\n")}\n请修正后重新输出完整 JSON。` : "";
    const raw = await callModel({
      system: renderAiPrompt("course-quiz-import-system", {
        chapterTitleList: quizImportChapterTitleList(chapters.map((c) => c.title)),
      }),
      prompt: `课程资料如下：\n\n${text}${retryNote}`,
      feature: "course-quiz",
      meta: { courseId: params.courseId, kind: "import" },
    });
    const validated = validateDrafts(parseJsonLoose(raw), text);
    drafts = validated.drafts;
    errors = validated.errors;
    if (drafts.length) break;
  }
  // 章名只保留合法已有章；其它归「未分章」
  const titleSet = new Set(chapters.map((c) => c.title));
  const normalized = drafts.map((d) => ({ ...d, chapterTitle: titleSet.has(d.chapterTitle) ? d.chapterTitle : "" }));
  return { drafts: normalized, errors, truncated };
}

/** 导入核对后提交：按题目选择的章名匹配 chapterId，重新去重落库 */
export async function commitImportDrafts(params: {
  courseId: number;
  items: { chapterTitle: string; question: QuizDraftQuestion }[];
}) {
  const chapters = await prisma.learnChapter.findMany({
    where: { courseId: params.courseId },
    select: { id: true, title: true },
  });
  const byTitle = new Map(chapters.map((c) => [c.title, c.id]));
  const groups = new Map<string, QuizDraftQuestion[]>();
  for (const item of params.items) {
    const title = byTitle.has(item.chapterTitle) ? item.chapterTitle : "";
    const list = groups.get(title) ?? [];
    list.push(item.question);
    groups.set(title, list);
  }
  let added = 0;
  let skipped = 0;
  for (const [title, drafts] of groups) {
    const res = await insertDrafts({
      courseId: params.courseId,
      chapterId: title ? (byTitle.get(title) ?? null) : null,
      chapterTitle: title,
      drafts,
      source: "import",
    });
    added += res.addedIds.length;
    skipped += res.skipped;
  }
  return { added, skipped };
}

/** 把上传文件抽成文本（docx/md/pdf/png）：png 走视觉转写，其余走 extractText */
export async function extractImportFiles(files: { name: string; buf: Buffer }[]): Promise<{ name: string; text: string; error?: string }[]> {
  const { extractText } = await import("@/lib/ai/extract");
  const out: { name: string; text: string; error?: string }[] = [];
  for (const file of files) {
    const ext = (file.name.split(".").pop() ?? "").toLowerCase();
    try {
      if (ext === "png" || ext === "jpg" || ext === "jpeg" || ext === "webp") {
        out.push({ name: file.name, text: await transcribeImage(file.buf, ext === "jpeg" ? "jpg" : ext) });
        continue;
      }
      if (!["docx", "md", "markdown", "pdf"].includes(ext)) {
        out.push({ name: file.name, text: "", error: `不支持 ${ext.toUpperCase() || "该"} 格式` });
        continue;
      }
      const res = await extractText(file.buf, ext);
      if (res.empty) out.push({ name: file.name, text: "", error: "没有解析到文字（扫描件请用 PNG 导入）" });
      else out.push({ name: file.name, text: res.text });
    } catch (e) {
      out.push({ name: file.name, text: "", error: e instanceof Error ? e.message : "解析失败" });
    }
  }
  return out;
}