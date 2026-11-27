import { bodyOf, fail, ok } from "@/features/courses/quiz/server/api";
import { generateQuizForChapter } from "@/features/courses/quiz/server/generate";
import type { QuestionType } from "@/features/courses/quiz/types";

type Body = {
  courseId?: number;
  chapterId?: number;
  count?: number;
  types?: QuestionType[];
  difficulty?: number;
  focus?: string;
};

export async function POST(request: Request) {
  const body = await bodyOf<Body>(request);
  const courseId = Number(body?.courseId);
  const chapterId = Number(body?.chapterId);
  if (!Number.isInteger(courseId) || !Number.isInteger(chapterId)) return fail("缺少 courseId / chapterId");
  try {
    const result = await generateQuizForChapter({
      courseId,
      chapterId,
      count: Number(body?.count ?? 5),
      types: body?.types,
      difficulty: body?.difficulty,
      focus: body?.focus,
    });
    return ok(result);
  } catch (e) {
    return fail(e);
  }
}