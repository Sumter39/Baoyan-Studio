import { courseIdOf, fail, ok } from "@/features/courses/quiz/server/api";
import { getQuizSummary } from "@/features/courses/quiz/server/practice";

export async function GET(request: Request) {
  const courseId = courseIdOf(new URL(request.url));
  if (!courseId) return fail("缺少 courseId");
  try {
    return ok({ summary: await getQuizSummary(courseId) });
  } catch (e) {
    return fail(e, 500);
  }
}