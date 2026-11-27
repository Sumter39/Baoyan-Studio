import { bodyOf, fail, ok } from "@/features/courses/quiz/server/api";
import { setWrongStatus } from "@/features/courses/quiz/server/practice";

type Body = { courseId?: number; status?: "active" | "mastered" | "ignored" };

export async function PATCH(request: Request, ctx: { params: Promise<{ questionId: string }> }) {
  const { questionId: raw } = await ctx.params;
  const questionId = Number(raw);
  const body = await bodyOf<Body>(request);
  const courseId = Number(body?.courseId);
  const status = body?.status;
  if (!Number.isInteger(questionId) || !Number.isInteger(courseId) || !status) return fail("bad request");
  if (!["active", "mastered", "ignored"].includes(status)) return fail("状态不合法");
  try {
    await setWrongStatus(courseId, questionId, status);
    return ok({});
  } catch (e) {
    return fail(e);
  }
}