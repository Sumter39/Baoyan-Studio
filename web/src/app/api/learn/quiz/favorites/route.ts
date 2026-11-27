import { bodyOf, courseIdOf, fail, ok } from "@/features/courses/quiz/server/api";
import { addFavorite, listFavorites, removeFavorite } from "@/features/courses/quiz/server/practice";

export async function GET(request: Request) {
  const courseId = courseIdOf(new URL(request.url));
  if (!courseId) return fail("缺少 courseId");
  try {
    return ok({ favorites: await listFavorites(courseId) });
  } catch (e) {
    return fail(e, 500);
  }
}

export async function POST(request: Request) {
  const body = await bodyOf<{ courseId?: number; questionId?: number }>(request);
  const courseId = Number(body?.courseId);
  const questionId = Number(body?.questionId);
  if (!Number.isInteger(courseId) || !Number.isInteger(questionId)) return fail("bad request");
  try {
    await addFavorite(courseId, questionId);
    return ok({});
  } catch (e) {
    return fail(e);
  }
}

export async function DELETE(request: Request) {
  const url = new URL(request.url);
  const courseId = courseIdOf(url);
  const questionId = Number(url.searchParams.get("questionId"));
  if (!courseId || !Number.isInteger(questionId)) return fail("bad request");
  try {
    await removeFavorite(courseId, questionId);
    return ok({});
  } catch (e) {
    return fail(e);
  }
}