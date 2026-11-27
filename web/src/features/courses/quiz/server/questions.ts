import "server-only";

import crypto from "node:crypto";

import { prisma } from "@/lib/prisma";
import type {
  AnswerValue,
  QuestionOption,
  QuestionStatus,
  QuestionType,
  QuizDraftQuestion,
  QuizRow,
  WrongStatus,
} from "../types";

/** 归一化文本：去掉空白与常见标点，用于来源校验与 fingerprint */
export function normalizeForMatch(text: string): string {
  return text
    .replace(/\s+/g, "")
    .replace(/[，。；、．,.!！?？:：;'"“”‘’（）()《》<>【】[\]]/g, "")
    .toLowerCase();
}

export function fingerprintOf(input: { type: string; stem: string; options?: QuestionOption[] | null }): string {
  const base = [
    normalizeForMatch(input.stem),
    input.type,
    normalizeForMatch(JSON.stringify((input.options ?? []).map((o) => [o.key, o.text]))),
  ].join("|");
  return crypto.createHash("sha1").update(base).digest("hex");
}

const TYPE_ALIASES: Record<string, QuestionType> = {
  single: "single",
  single_choice: "single",
  单选: "single",
  multiple: "multiple",
  multi: "multiple",
  multiple_choice: "multiple",
  多选: "multiple",
  judge: "judge",
  true_false: "judge",
  boolean: "judge",
  判断: "judge",
  fill: "fill",
  blank: "fill",
  fill_blank: "fill",
  填空: "fill",
};

const LETTERS = "ABCDEFGH";

function asText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeOptions(raw: unknown): { options: QuestionOption[]; error?: string } {
  if (!Array.isArray(raw)) return { options: [] };
  const seen = new Set<string>();
  const options: QuestionOption[] = [];
  for (const item of raw.slice(0, 8)) {
    const rec = item as { key?: unknown; text?: unknown };
    const text = asText(rec?.text);
    if (!text) continue;
    let key = asText(rec?.key).toUpperCase();
    if (!LETTERS.includes(key)) key = LETTERS[options.length] ?? "";
    if (!key || seen.has(key)) return { options: [], error: "选项 key 缺失或重复" };
    seen.add(key);
    options.push({ key, text });
  }
  return { options };
}

/**
 * 校验模型输出的一批题：返回可落库的草稿与逐条错误。
 * `content` 是该批题允许引用的正文（章节正文或导入文本），sourceQuote 必须能在其中找到。
 */
export function validateDrafts(raw: unknown, content: string): { drafts: QuizDraftQuestion[]; errors: string[] } {
  const list = (raw as { questions?: unknown })?.questions;
  if (!Array.isArray(list)) return { drafts: [], errors: ["输出不是 {questions:[…]} 结构"] };
  const haystack = normalizeForMatch(content);
  const drafts: QuizDraftQuestion[] = [];
  const errors: string[] = [];

  list.slice(0, 20).forEach((item, index) => {
    const rec = (item ?? {}) as Record<string, unknown>;
    const at = `第 ${index + 1} 题`;
    const type = TYPE_ALIASES[asText(rec.type).toLowerCase() || asText(rec.type)] ?? "";
    if (!type) return errors.push(`${at}：题型不支持`);
    const stem = asText(rec.stem);
    if (stem.length < 6) return errors.push(`${at}：题干太短`);
    const explanation = asText(rec.explanation);
    if (explanation.length < 2) return errors.push(`${at}：缺解析`);

    const { options, error: optionError } = normalizeOptions(rec.options);
    if (optionError) return errors.push(`${at}：${optionError}`);

    let answer: AnswerValue;
    if (type === "judge") {
      const rawAnswer = rec.answer;
      const judgeText = asText(Array.isArray(rawAnswer) ? rawAnswer[0] : rawAnswer).toLowerCase();
      if (typeof rawAnswer === "boolean") answer = rawAnswer;
      else if (["true", "t", "对", "正确", "是", "yes", "√"].includes(judgeText)) answer = true;
      else if (["false", "f", "错", "错误", "否", "no", "×"].includes(judgeText)) answer = false;
      else return errors.push(`${at}：判断题答案必须是 true/false`);
    } else if (type === "fill") {
      const values = (Array.isArray(rec.answer) ? rec.answer : [rec.answer])
        .map((v) => asText(v))
        .filter(Boolean)
        .slice(0, 4);
      if (!values.length) return errors.push(`${at}：填空题缺答案`);
      answer = values;
    } else {
      const keys = (Array.isArray(rec.answer) ? rec.answer : [rec.answer])
        .map((v) => asText(v).toUpperCase())
        .filter((key) => key && LETTERS.includes(key));
      const unique = [...new Set(keys)];
      if (!unique.length) return errors.push(`${at}：缺答案`);
      if (type === "single" && unique.length !== 1) return errors.push(`${at}：单选题只能有一个答案`);
      if (type === "multiple" && unique.length < 2) return errors.push(`${at}：多选题至少两个答案`);
      if (unique.some((key) => !options.some((o) => o.key === key))) return errors.push(`${at}：答案不在选项里`);
      answer = unique;
    }

    if ((type === "single" || type === "multiple") && options.length < 2) return errors.push(`${at}：选项少于 2 个`);
    if (type === "judge" && options.length) return errors.push(`${at}：判断题不应带选项`);

    const sourceQuote = asText(rec.sourceQuote).slice(0, 500);
    const quoteKey = normalizeForMatch(sourceQuote);
    if (quoteKey.length < 10) return errors.push(`${at}：缺来源片段`);
    if (!haystack.includes(quoteKey)) return errors.push(`${at}：来源片段不在正文里`);

    const tags = Array.isArray(rec.tags)
      ? (rec.tags as unknown[]).map((t) => asText(t)).filter(Boolean).slice(0, 3)
      : [];
    const difficultyRaw = Number(rec.difficulty);
    const difficulty = Number.isFinite(difficultyRaw) ? Math.min(3, Math.max(1, Math.round(difficultyRaw))) : 2;

    drafts.push({
      type,
      stem,
      options,
      answer,
      explanation,
      difficulty,
      tags,
      sourceQuote,
      chapterTitle: asText(rec.chapterTitle),
    });
  });

  return { drafts, errors };
}

type QuestionWithState = {
  id: number;
  chapterId: number | null;
  chapter: { title: string } | null;
  sourceChapterTitle: string;
  type: string;
  stem: string;
  options: unknown;
  difficulty: number;
  tags: unknown;
  status: string;
  source: string;
  wrongState: { wrongCount: number; status: string; correctStreak: number } | null;
  favorites: { id: number }[];
};

export function toQuizRow(row: QuestionWithState): QuizRow {
  return {
    id: row.id,
    chapterId: row.chapterId,
    chapterTitle: row.chapter?.title ?? row.sourceChapterTitle,
    type: row.type as QuestionType,
    stem: row.stem,
    difficulty: row.difficulty,
    tags: Array.isArray(row.tags) ? (row.tags as string[]) : [],
    status: row.status as QuestionStatus,
    source: row.source as "ai" | "import" | "manual",
    starred: row.favorites.length > 0,
    wrong: row.wrongState
      ? { wrongCount: row.wrongState.wrongCount, status: row.wrongState.status as WrongStatus, streak: row.wrongState.correctStreak }
      : null,
  };
}

export const questionInclude = {
  chapter: { select: { title: true } },
  wrongState: { select: { wrongCount: true, status: true, correctStreak: true } },
  favorites: { select: { id: true }, take: 1 },
} as const;

/** 落库一批题：同课程 fingerprint 去重，返回实际新增 id 与跳过数 */
export async function insertDrafts(params: {
  courseId: number;
  chapterId: number | null;
  chapterTitle: string;
  drafts: QuizDraftQuestion[];
  source: "ai" | "import" | "manual";
  sourceRunId?: string | null;
  sourceThreadId?: number | null;
}): Promise<{ addedIds: number[]; skipped: number }> {
  const { courseId, chapterId, chapterTitle, drafts, source, sourceRunId, sourceThreadId } = params;
  if (!drafts.length) return { addedIds: [], skipped: 0 };

  const existing = await prisma.learnQuestion.findMany({
    where: { courseId, fingerprint: { in: drafts.map(fingerprintOf) } },
    select: { fingerprint: true },
  });
  const taken = new Set(existing.map((r) => r.fingerprint));
  const latestVersion = await prisma.learnCourseVersion.findFirst({
    where: { courseId },
    orderBy: { id: "desc" },
    select: { id: true },
  });

  const addedIds: number[] = [];
  let skipped = 0;
  for (const draft of drafts) {
    const fingerprint = fingerprintOf(draft);
    if (taken.has(fingerprint)) {
      skipped += 1;
      continue;
    }
    taken.add(fingerprint);
    const row = await prisma.learnQuestion.create({
      data: {
        courseId,
        chapterId,
        sourceVersionId: latestVersion?.id ?? null,
        sourceChapterTitle: chapterTitle,
        sourceQuote: draft.sourceQuote,
        type: draft.type,
        stem: draft.stem,
        options: draft.type === "judge" ? [] : draft.options,
        answer: draft.answer as object,
        explanation: draft.explanation,
        difficulty: draft.difficulty,
        tags: draft.tags,
        source,
        sourceRunId: sourceRunId ?? null,
        sourceThreadId: sourceThreadId ?? null,
        fingerprint,
      },
      select: { id: true },
    });
    addedIds.push(row.id);
  }
  return { addedIds, skipped };
}

/** 题目详情（编辑抽屉用）：含答案与解析 */
export async function questionForEdit(courseId: number, id: number) {
  const row = await prisma.learnQuestion.findFirst({ where: { id, courseId } });
  if (!row) return null;
  return {
    id: row.id,
    chapterId: row.chapterId,
    type: row.type as QuestionType,
    stem: row.stem,
    options: Array.isArray(row.options) ? (row.options as QuestionOption[]) : [],
    answer: row.answer as AnswerValue,
    explanation: row.explanation,
    sourceChapterTitle: row.sourceChapterTitle,
    sourceQuote: row.sourceQuote,
    difficulty: row.difficulty,
    tags: Array.isArray(row.tags) ? (row.tags as string[]) : [],
    status: row.status,
  };
}

/** 编辑题目：改答案时重置该题错题状态（对齐计划 §6） */
export async function updateQuestion(params: {
  courseId: number;
  id: number;
  data: { stem: string; options: QuestionOption[]; answer: AnswerValue; explanation: string; sourceQuote: string };
}) {
  const { courseId, id, data } = params;
  const current = await prisma.learnQuestion.findFirst({ where: { id, courseId } });
  if (!current) return null;
  const answerChanged = JSON.stringify(current.answer) !== JSON.stringify(data.answer);
  await prisma.$transaction(async (tx) => {
    await tx.learnQuestion.update({
      where: { id },
      data: {
        stem: data.stem,
        options: data.options,
        answer: data.answer as object,
        explanation: data.explanation,
        sourceQuote: data.sourceQuote,
        fingerprint: fingerprintOf({ type: current.type, stem: data.stem, options: data.options }),
      },
    });
    if (answerChanged) {
      await tx.learnWrongState.upsert({
        where: { questionId: id },
        create: { questionId: id, courseId, wrongCount: 0, correctStreak: 0, status: "active" },
        update: { wrongCount: 0, correctStreak: 0, status: "active", lastWrongAt: null, lastCorrectAt: null },
      });
    }
  });
  return { answerChanged };
}

/** 恢复存档题目；错题与收藏记录保持原样 */
export async function restoreQuestion(params: { courseId: number; id: number }) {
  const { courseId, id } = params;
  const question = await prisma.learnQuestion.findFirst({ where: { id, courseId }, select: { status: true } });
  if (!question) return { ok: false as const, error: "题目不存在" };
  if (question.status !== "archived") return { ok: false as const, error: "题目未存档" };
  await prisma.learnQuestion.update({ where: { id }, data: { status: "active" } });
  return { ok: true as const };
}

/** 存档；硬删同时清理作答、错题、收藏与练习会话快照 */
export async function archiveQuestion(params: { courseId: number; id: number; hard?: boolean }) {
  const { courseId, id, hard } = params;
  if (!hard) {
    const question = await prisma.learnQuestion.findFirst({ where: { id, courseId }, select: { id: true } });
    if (!question) return { ok: false as const, error: "题目不存在" };
    await prisma.learnQuestion.update({ where: { id }, data: { status: "archived" } });
    return { ok: true as const, hard: false };
  }

  const deleted = await prisma.$transaction(async (tx) => {
    const question = await tx.learnQuestion.findFirst({ where: { id, courseId }, select: { id: true } });
    if (!question) return false;
    const sessions = await tx.learnPracticeSession.findMany({
      where: { courseId },
      select: { id: true, questionIds: true },
    });
    await tx.learnQuestion.delete({ where: { id } });
    for (const session of sessions) {
      const ids = Array.isArray(session.questionIds) ? (session.questionIds as number[]) : [];
      if (!ids.includes(id)) continue;
      const questionIds = ids.filter((questionId) => questionId !== id);
      if (!questionIds.length) {
        await tx.learnPracticeSession.delete({ where: { id: session.id } });
        continue;
      }
      const correct = await tx.learnAttempt.count({ where: { sessionId: session.id, correct: true } });
      await tx.learnPracticeSession.update({
        where: { id: session.id },
        data: { questionIds, total: questionIds.length, correct },
      });
    }
    return true;
  });
  if (!deleted) return { ok: false as const, error: "题目不存在" };
  return { ok: true as const, hard: true };
}