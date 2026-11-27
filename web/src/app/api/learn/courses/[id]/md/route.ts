import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

/** 课程正文全文：编辑器进入时按需拉取，不随工作台 SSR 载荷下发（长文主因为 ms 级，载荷可到数百 KB） */
export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const courseId = Number(id);
  if (!Number.isInteger(courseId)) {
    return NextResponse.json({ ok: false, error: "bad id" }, { status: 400 });
  }
  const course = await prisma.learnCourse.findUnique({
    where: { id: courseId },
    select: { md: true },
  });
  if (!course) {
    return NextResponse.json({ ok: false, error: "课程不存在" }, { status: 404 });
  }
  return NextResponse.json({ ok: true, md: course.md });
}
