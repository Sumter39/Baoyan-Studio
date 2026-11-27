import { bodyOf, fail, ok } from "@/features/courses/quiz/server/api";
import { commitImportDrafts } from "@/features/courses/quiz/server/generate";
import type { QuizDraftQuestion } from "@/features/courses/quiz/types";

type Body = {
  courseId?: number;
  items?: { chapterTitle?: string; question?: QuizDraftQuestion }[];
};

export async function POST(request: Request) {
  const body = await bodyOf<Body>(request);
  const courseId = Number(body?.courseId);
  const items = Array.isArray(body?.items) ? body.items : [];
  if (!Number.isInteger(courseId) || !items.length) return fail("没有勾选题目");
  const cleaned = items
    .filter((item) => item?.question && typeof item.question.stem === "string")
    .map((item) => ({
      chapterTitle: typeof item.chapterTitle === "string" ? item.chapterTitle : "",
      question: item.question as QuizDraftQuestion,
    }));
  try {
    const result = await commitImportDrafts({ courseId, items: cleaned });
    return ok(result);
  } catch (e) {
    return fail(e);
  }
}