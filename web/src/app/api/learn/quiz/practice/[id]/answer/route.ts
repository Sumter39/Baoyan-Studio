import { bodyOf, fail, ok } from "@/features/courses/quiz/server/api";
import { answerQuestion } from "@/features/courses/quiz/server/practice";
import type { AnswerValue } from "@/features/courses/quiz/types";

type Body = { courseId?: number; questionId?: number; answer?: AnswerValue; durationMs?: number };

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const sessionId = Number(id);
  const body = await bodyOf<Body>(request);
  const courseId = Number(body?.courseId);
  const questionId = Number(body?.questionId);
  if (!Number.isInteger(sessionId) || !Number.isInteger(courseId) || !Number.isInteger(questionId)) return fail("bad request");
  if (body?.answer === undefined || body?.answer === null) return fail("缺少答案");
  try {
    const grade = await answerQuestion({
      courseId,
      sessionId,
      questionId,
      answer: body.answer,
      durationMs: Number(body.durationMs ?? 0),
    });
    return ok({ grade });
  } catch (e) {
    return fail(e);
  }
}