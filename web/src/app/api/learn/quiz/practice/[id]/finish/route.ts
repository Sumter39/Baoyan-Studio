import { bodyOf, fail, ok } from "@/features/courses/quiz/server/api";
import { finishPracticeSession } from "@/features/courses/quiz/server/practice";

type Body = { courseId?: number };

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const sessionId = Number(id);
  const body = await bodyOf<Body>(request);
  const courseId = Number(body?.courseId);
  if (!Number.isInteger(sessionId) || !Number.isInteger(courseId)) return fail("bad request");
  try {
    const report = await finishPracticeSession(courseId, sessionId);
    return ok({
      total: report.session.total,
      correct: report.session.correct,
      wrong: report.wrong,
      session: report.detail,
    });
  } catch (e) {
    return fail(e, 500);
  }
}