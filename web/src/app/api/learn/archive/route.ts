import { NextResponse } from "next/server";

import { prisma } from "@/lib/prisma";

export async function GET() {
  try {
    const [courses, questions] = await Promise.all([
      prisma.learnCourse.findMany({
        where: { archivedAt: { not: null } },
        orderBy: { archivedAt: "desc" },
        select: {
          id: true,
          name: true,
          archivedAt: true,
          createdAt: true,
          updatedAt: true,
          _count: {
            select: {
              chapters: true,
              files: { where: { kind: "courseware" } },
            },
          },
        },
      }),
      prisma.learnQuestion.findMany({
        where: { status: "archived" },
        orderBy: { updatedAt: "desc" },
        select: {
          id: true,
          courseId: true,
          stem: true,
          type: true,
          sourceChapterTitle: true,
          createdAt: true,
          updatedAt: true,
          course: { select: { name: true } },
          chapter: { select: { title: true } },
        },
      }),
    ]);

    return NextResponse.json({
      ok: true,
      courses: courses.map((course) => ({
        id: course.id,
        name: course.name,
        archivedAt: course.archivedAt,
        createdAt: course.createdAt,
        updatedAt: course.updatedAt,
        chapterCount: course._count.chapters,
        coursewareCount: course._count.files,
      })),
      questions: questions.map((question) => ({
        id: question.id,
        courseId: question.courseId,
        courseName: question.course.name,
        chapterTitle: question.chapter?.title ?? question.sourceChapterTitle,
        stem: question.stem,
        type: question.type,
        // 题目没有独立存档时间字段；写入 archived 状态时 updatedAt 即存档时间
        archivedAt: question.updatedAt,
        createdAt: question.createdAt,
        updatedAt: question.updatedAt,
      })),
    });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "读取存档失败" },
      { status: 500 },
    );
  }
}
