import { fail, ok } from "@/features/courses/quiz/server/api";
import { getPracticeSession } from "@/features/courses/quiz/server/practice";

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const sessionId = Number(id);
  const courseId = Number(new URL(request.url).searchParams.get("courseId"));
  if (!Number.isInteger(sessionId) || !Number.isInteger(courseId)) return fail("bad id");
  try {
    const session = await getPracticeSession(courseId, sessionId);
    if (!session) return fail("练习不存在", 404);
    return ok({ session });
  } catch (e) {
    return fail(e, 500);
  }
}