import "server-only";

import { prisma } from "@/lib/prisma";
import { checkAnswer, PRACTICE_LIMIT, type AnswerValue, type PracticeMode, type QuizGrade, type QuizSessionDetail } from "../types";
import { questionInclude, toQuizRow } from "./questions";

const shuffle = <T,>(list: T[]): T[] => {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
};

/** 建会话：题序在开始时冻结；显式传 questionIds 时按传入顺序（单题/本章/收藏组卷） */
export async function createPracticeSession(params: {
  courseId: number;
  mode: PracticeMode;
  questionIds?: number[];
  chapterId?: number | null;
  count?: number;
}) {
  const { courseId, mode } = params;
  const limit = Math.min(PRACTICE_LIMIT, Math.max(1, Math.round(params.count ?? PRACTICE_LIMIT)));

  let ids: number[] = [];
  if (params.questionIds?.length) {
    const rows = await prisma.learnQuestion.findMany({
      where: { courseId, id: { in: params.questionIds }, status: { in: ["active", "stale"] } },
      select: { id: true },
    });
    const allowed = new Set(rows.map((r) => r.id));
    ids = params.questionIds.filter((id) => allowed.has(id)).slice(0, limit);
  } else if (mode === "chapter") {
    if (!params.chapterId) throw new Error("缺少章节");
    const rows = await prisma.learnQuestion.findMany({
      where: { courseId, chapterId: params.chapterId, status: { in: ["active", "stale"] } },
      select: { id: true },
    });
    ids = shuffle(rows.map((r) => r.id)).slice(0, limit);
  } else if (mode === "wrong") {
    const rows = await prisma.learnWrongState.findMany({
      where: { courseId, status: "active", question: { status: { in: ["active", "stale"] } } },
      orderBy: [{ wrongCount: "desc" }, { lastWrongAt: "desc" }],
      select: { questionId: true },
    });
    ids = rows.map((r) => r.questionId).slice(0, limit);
  } else if (mode === "fav") {
    const rows = await prisma.learnFavorite.findMany({
      where: { courseId, question: { status: { in: ["active", "stale"] } } },
      orderBy: { createdAt: "desc" },
      select: { questionId: true },
    });
    ids = rows.map((r) => r.questionId).slice(0, limit);
  } else {
    const rows = await prisma.learnQuestion.findMany({
      where: { courseId, status: { in: ["active", "stale"] } },
      select: { id: true },
    });
    ids = shuffle(rows.map((r) => r.id)).slice(0, limit);
  }

  if (!ids.length) throw new Error("没有可以练习的题目");
  const session = await prisma.learnPracticeSession.create({
    data: {
      courseId,
      mode,
      filter: params.chapterId ? { chapterId: params.chapterId } : undefined,
      questionIds: ids,
      total: ids.length,
    },
  });
  return session;
}

/** 会话详情：题目不带答案；已答题带判分结果，刷新可恢复 */
export async function getPracticeSession(courseId: number, id: number): Promise<QuizSessionDetail | null> {
  const session = await prisma.learnPracticeSession.findFirst({
    where: { id, courseId },
    include: { attempts: { orderBy: { createdAt: "asc" } } },
  });
  if (!session) return null;
  const ids = Array.isArray(session.questionIds) ? (session.questionIds as number[]) : [];
  const questions = await prisma.learnQuestion.findMany({
    where: { id: { in: ids } },
    include: { chapter: { select: { title: true } } },
  });
  const byId = new Map(questions.map((q) => [q.id, q]));
  const ordered = ids.map((qid) => byId.get(qid)).filter((q): q is NonNullable<typeof q> => !!q);
  const attemptByQuestion = new Map(session.attempts.map((a) => [a.questionId, a]));

  const grades: QuizGrade[] = ordered
    .filter((q) => attemptByQuestion.has(q.id))
    .map((q) => {
      const attempt = attemptByQuestion.get(q.id)!;
      return {
        questionId: q.id,
        correct: attempt.correct,
        correctAnswer: q.answer as AnswerValue,
        explanation: q.explanation,
        sourceChapterTitle: q.chapter?.title ?? q.sourceChapterTitle,
        sourceQuote: q.sourceQuote,
      };
    });

  const answered = new Set(session.attempts.map((a) => a.questionId));
  const current = ordered.find((q) => !answered.has(q.id)) ?? null;

  return {
    id: session.id,
    mode: session.mode as PracticeMode,
    total: session.total,
    correct: session.correct,
    finished: !!session.finishedAt,
    createdAt: session.startedAt.toISOString(),
    questions: ordered.map((q) => ({
      id: q.id,
      chapterId: q.chapterId,
      chapterTitle: q.chapter?.title ?? q.sourceChapterTitle,
      type: q.type as QuizSessionDetail["questions"][number]["type"],
      stem: q.stem,
      options: Array.isArray(q.options) ? (q.options as { key: string; text: string }[]) : [],
    })),
    grades,
    currentQuestionId: current?.id ?? null,
  };
}

/** 提交作答：判分 + 会话计数 + 错题状态同事务 */
export async function answerQuestion(params: {
  courseId: number;
  sessionId: number;
  questionId: number;
  answer: AnswerValue;
  durationMs?: number;
}) {
  const session = await prisma.learnPracticeSession.findFirst({
    where: { id: params.sessionId, courseId: params.courseId, finishedAt: null },
  });
  if (!session) throw new Error("练习会话不存在或已结束");
  const ids = Array.isArray(session.questionIds) ? (session.questionIds as number[]) : [];
  if (!ids.includes(params.questionId)) throw new Error("这道题不在本轮练习里");
  const question = await prisma.learnQuestion.findFirst({
    where: { id: params.questionId, courseId: params.courseId },
    include: { chapter: { select: { title: true } } },
  });
  if (!question) throw new Error("题目不存在");
  const duplicated = await prisma.learnAttempt.findFirst({
    where: { sessionId: session.id, questionId: question.id },
    select: { id: true },
  });
  if (duplicated) throw new Error("这道题本轮已经答过了");

  const correctAnswer = question.answer as AnswerValue;
  const correct = checkAnswer(question.type as QuizSessionDetail["questions"][number]["type"], params.answer, correctAnswer);
  const now = new Date();

  await prisma.$transaction(async (tx) => {
    await tx.learnAttempt.create({
      data: {
        sessionId: session.id,
        questionId: question.id,
        answer: params.answer as object,
        correct,
        durationMs: Math.max(0, Math.round(params.durationMs ?? 0)),
      },
    });
    if (correct) await tx.learnPracticeSession.update({ where: { id: session.id }, data: { correct: { increment: 1 } } });
    const state = await tx.learnWrongState.findUnique({ where: { questionId: question.id } });
    if (!correct) {
      await tx.learnWrongState.upsert({
        where: { questionId: question.id },
        create: {
          questionId: question.id,
          courseId: params.courseId,
          wrongCount: 1,
          correctStreak: 0,
          lastWrongAt: now,
          status: "active",
        },
        update: {
          wrongCount: { increment: 1 },
          correctStreak: 0,
          lastWrongAt: now,
          status: "active",
        },
      });
    } else if (state) {
      const streak = state.correctStreak + 1;
      await tx.learnWrongState.update({
        where: { questionId: question.id },
        data: {
          correctStreak: streak,
          lastCorrectAt: now,
          status: state.status === "ignored" ? "ignored" : streak >= 2 ? "mastered" : "active",
        },
      });
    }
  });

  return {
    questionId: question.id,
    correct,
    correctAnswer,
    explanation: question.explanation,
    sourceChapterTitle: question.chapter?.title ?? question.sourceChapterTitle,
    sourceQuote: question.sourceQuote,
  } satisfies QuizGrade;
}

/** 结束会话：返回本轮报告（错题 + 分数） */
export async function finishPracticeSession(courseId: number, sessionId: number) {
  const session = await prisma.learnPracticeSession.findFirst({ where: { id: sessionId, courseId } });
  if (!session) throw new Error("练习会话不存在");
  if (!session.finishedAt) {
    await prisma.learnPracticeSession.update({ where: { id: sessionId }, data: { finishedAt: new Date() } });
  }
  const fresh = await prisma.learnPracticeSession.findUnique({ where: { id: sessionId } });
  const wrongAttempts = await prisma.learnAttempt.findMany({
    where: { sessionId, correct: false },
    orderBy: { createdAt: "asc" },
    include: { question: { include: questionInclude } },
  });
  const detail = await getPracticeSession(courseId, sessionId);
  return {
    session: fresh!,
    detail,
    wrong: wrongAttempts.map((a) => toQuizRow(a.question)),
  };
}

/** 概览：总数 / 已掌握 / 待重练 / 收藏 / 按章 / 未完成会话 */
export async function getQuizSummary(courseId: number) {
  const [total, mastered, wrongActive, favCount, chapters, questionsByChapter, unfinished, lastFinished] =
    await Promise.all([
      prisma.learnQuestion.count({ where: { courseId, status: "active" } }),
      prisma.learnWrongState.count({ where: { courseId, status: "mastered" } }),
      prisma.learnWrongState.count({ where: { courseId, status: "active" } }),
      prisma.learnFavorite.count({ where: { courseId } }),
      prisma.learnChapter.findMany({ where: { courseId }, orderBy: { order: "asc" }, select: { id: true, title: true } }),
      prisma.learnQuestion.groupBy({
        by: ["chapterId"],
        where: { courseId, status: "active" },
        _count: { _all: true },
      }),
      prisma.learnPracticeSession.findFirst({
        where: { courseId, finishedAt: null },
        orderBy: { startedAt: "desc" },
        include: { _count: { select: { attempts: true } } },
      }),
      prisma.learnPracticeSession.findFirst({
        where: { courseId, finishedAt: { not: null } },
        orderBy: { startedAt: "desc" },
        select: { id: true, total: true, correct: true, startedAt: true },
      }),
    ]);

  const masteredByChapterRows = await prisma.learnWrongState.findMany({
    where: { courseId, status: "mastered" },
    select: { question: { select: { chapterId: true } } },
  });
  const masteredCounts = new Map<number | null, number>();
  for (const row of masteredByChapterRows) {
    const key = row.question.chapterId;
    masteredCounts.set(key, (masteredCounts.get(key) ?? 0) + 1);
  }
  const totalByChapter = new Map<number | null, number>();
  for (const row of questionsByChapter) {
    totalByChapter.set(row.chapterId, row._count._all);
  }

  return {
    total,
    mastered,
    wrongActive,
    favCount,
    chapters: chapters.map((c) => ({
      id: c.id,
      title: c.title,
      total: totalByChapter.get(c.id) ?? 0,
      mastered: masteredCounts.get(c.id) ?? 0,
    })),
    unfinished: unfinished
      ? {
          id: unfinished.id,
          mode: unfinished.mode as PracticeMode,
          answered: unfinished._count.attempts,
          total: unfinished.total,
          questionIds: Array.isArray(unfinished.questionIds) ? (unfinished.questionIds as number[]) : [],
        }
      : null,
    lastFinished: lastFinished
      ? { id: lastFinished.id, total: lastFinished.total, correct: lastFinished.correct, createdAt: lastFinished.startedAt.toISOString() }
      : null,
  };
}

/** 错题列表：待重练 + 已掌握 */
export async function listWrong(courseId: number) {
  const rows = await prisma.learnWrongState.findMany({
    where: { courseId, status: { in: ["active", "mastered"] } },
    orderBy: [{ status: "asc" }, { wrongCount: "desc" }, { lastWrongAt: "desc" }],
    include: { question: { include: questionInclude } },
  });
  return rows
    .filter((row) => row.question.status !== "archived")
    .map((row) => ({
      question: toQuizRow(row.question),
      wrongCount: row.wrongCount,
      status: row.status as "active" | "mastered",
      lastWrongAt: row.lastWrongAt?.toISOString() ?? null,
    }));
}

export async function setWrongStatus(courseId: number, questionId: number, status: "active" | "mastered" | "ignored") {
  const row = await prisma.learnWrongState.findFirst({ where: { questionId, courseId } });
  if (!row) throw new Error("这道题还没有错题记录");
  await prisma.learnWrongState.update({ where: { questionId }, data: { status } });
}

export async function listFavorites(courseId: number) {
  const rows = await prisma.learnFavorite.findMany({
    where: { courseId },
    orderBy: { createdAt: "desc" },
    include: { question: { include: questionInclude } },
  });
  return rows
    .filter((row) => row.question.status !== "archived")
    .map((row) => ({ question: toQuizRow(row.question), createdAt: row.createdAt.toISOString() }));
}

export async function addFavorite(courseId: number, questionId: number) {
  const question = await prisma.learnQuestion.findFirst({ where: { id: questionId, courseId }, select: { id: true } });
  if (!question) throw new Error("题目不存在");
  await prisma.learnFavorite.upsert({
    where: { questionId },
    create: { courseId, questionId },
    update: {},
  });
}

export async function removeFavorite(courseId: number, questionId: number) {
  await prisma.learnFavorite.deleteMany({ where: { courseId, questionId } });
}

/** 题目列表：默认 active/stale，按章顺序、创建序排列 */
export async function listQuestions(courseId: number, opts?: { status?: string; q?: string }) {
  const chapters = await prisma.learnChapter.findMany({
    where: { courseId },
    orderBy: { order: "asc" },
    select: { id: true, order: true },
  });
  const chapterOrder = new Map(chapters.map((c, i) => [c.id, i]));
  const rows = await prisma.learnQuestion.findMany({
    where: {
      courseId,
      ...(opts?.status && opts.status !== "all" ? { status: opts.status } : { status: { in: ["active", "stale"] } }),
      ...(opts?.q ? { stem: { contains: opts.q } } : {}),
    },
    include: questionInclude,
  });
  return rows
    .map((row) => toQuizRow(row))
    .sort((a, b) => {
      const ao = a.chapterId != null ? (chapterOrder.get(a.chapterId) ?? 999) : 998;
      const bo = b.chapterId != null ? (chapterOrder.get(b.chapterId) ?? 999) : 998;
      return ao - bo || a.id - b.id;
    });
}