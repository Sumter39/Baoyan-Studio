import { bodyOf, fail, ok } from "@/features/courses/quiz/server/api";
import { createPracticeSession, getPracticeSession } from "@/features/courses/quiz/server/practice";
import { prisma } from "@/lib/prisma";
import type { PracticeMode } from "@/features/courses/quiz/types";

type Body = {
  courseId?: number;
  mode?: PracticeMode;
  questionIds?: number[];
  chapterId?: number | null;
  count?: number;
};

export async function POST(request: Request) {
  const body = await bodyOf<Body>(request);
  const courseId = Number(body?.courseId);
  const mode = body?.mode;
  if (!Number.isInteger(courseId) || !mode) return fail("缺少 courseId / mode");
  try {
    const session = await createPracticeSession({
      courseId,
      mode,
      questionIds: Array.isArray(body?.questionIds) ? body.questionIds.map(Number).filter(Number.isInteger) : undefined,
      chapterId: body?.chapterId ?? null,
      count: body?.count,
    });
    const detail = await getPracticeSession(courseId, session.id);
    return ok({ session: detail });
  } catch (e) {
    return fail(e);
  }
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const courseId = Number(url.searchParams.get("courseId"));
  if (!Number.isInteger(courseId)) return fail("缺少 courseId");
  try {
    const [unfinished, recent] = await Promise.all([
      prisma.learnPracticeSession.findMany({
        where: { courseId, finishedAt: null },
        orderBy: { startedAt: "desc" },
        take: 5,
        include: { _count: { select: { attempts: true } } },
      }),
      prisma.learnPracticeSession.findMany({
        where: { courseId },
        orderBy: { startedAt: "desc" },
        take: 10,
        include: { _count: { select: { attempts: true } } },
      }),
    ]);
    return ok({
      unfinished: unfinished.map((s) => ({ id: s.id, mode: s.mode, answered: s._count.attempts, total: s.total, startedAt: s.startedAt.toISOString() })),
      recent: recent.map((s) => ({
        id: s.id,
        mode: s.mode,
        answered: s._count.attempts,
        total: s.total,
        correct: s.correct,
        finished: !!s.finishedAt,
        startedAt: s.startedAt.toISOString(),
      })),
    });
  } catch (e) {
    return fail(e, 500);
  }
}