import { NextResponse } from "next/server";

import { courseIdOf, fail } from "@/features/courses/quiz/server/api";
import { listQuestions } from "@/features/courses/quiz/server/practice";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const courseId = courseIdOf(url);
  if (!courseId) return fail("缺少 courseId");
  try {
    const status = url.searchParams.get("status") ?? undefined;
    const q = url.searchParams.get("q") ?? undefined;
    const questions = await listQuestions(courseId, { status: status ?? undefined, q: q ?? undefined });
    return NextResponse.json({ ok: true, questions });
  } catch (e) {
    return fail(e, 500);
  }
}