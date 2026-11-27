import { bodyOf, fail, ok } from "@/features/courses/quiz/server/api";
import { archiveQuestion, questionForEdit, restoreQuestion, updateQuestion } from "@/features/courses/quiz/server/questions";
import type { AnswerValue, QuestionOption } from "@/features/courses/quiz/types";

type Body = {
  courseId?: number;
  stem?: string;
  options?: QuestionOption[];
  answer?: AnswerValue;
  explanation?: string;
  sourceQuote?: string;
  restore?: boolean;
};

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const questionId = Number(id);
  const courseId = Number(new URL(request.url).searchParams.get("courseId"));
  if (!Number.isInteger(questionId) || !Number.isInteger(courseId)) return fail("bad id");
  const question = await questionForEdit(courseId, questionId);
  if (!question) return fail("题目不存在", 404);
  return ok({ question });
}

export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const questionId = Number(id);
  const body = await bodyOf<Body>(request);
  const courseId = Number(body?.courseId);
  if (!Number.isInteger(questionId) || !Number.isInteger(courseId)) return fail("bad id");
  if (body?.restore) {
    const res = await restoreQuestion({ courseId, id: questionId });
    if (!res.ok) return fail(res.error, 400);
    return ok(res);
  }
  if (!body?.stem?.trim()) return fail("题干不能为空");
  try {
    const res = await updateQuestion({
      courseId,
      id: questionId,
      data: {
        stem: body.stem.trim(),
        options: Array.isArray(body.options) ? body.options : [],
        answer: body.answer ?? [],
        explanation: body.explanation?.trim() ?? "",
        sourceQuote: body.sourceQuote ?? "",
      },
    });
    if (!res) return fail("题目不存在", 404);
    return ok(res);
  } catch (e) {
    return fail(e);
  }
}

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const questionId = Number(id);
  const url = new URL(request.url);
  const courseId = Number(url.searchParams.get("courseId"));
  if (!Number.isInteger(questionId) || !Number.isInteger(courseId)) return fail("bad id");
  const hard = url.searchParams.get("hard") === "1";
  const res = await archiveQuestion({ courseId, id: questionId, hard });
  if (!res.ok) return fail(res.error, 400);
  return ok({ hard: res.hard });
}