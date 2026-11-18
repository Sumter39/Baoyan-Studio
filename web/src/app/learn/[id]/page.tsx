import { connection } from "next/server";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import type { ChatMsg } from "@/features/courses/chat/pane";
import { Workbench } from "@/features/courses/workbench";

export const instant = false;

export default async function LearnCoursePage({ params }: { params: Promise<{ id: string }> }) {
  // 工作台要显示课程的最新状态，显式声明按请求时渲染
  await connection();
  const { id } = await params;
  const courseId = Number(id);
  if (!Number.isInteger(courseId)) notFound();

  const course = await prisma.learnCourse.findUnique({
    where: { id: courseId },
    include: {
      chapters: { orderBy: { order: "asc" }, select: { id: true, title: true, content: true } },
      files: { orderBy: { id: "asc" }, select: { id: true, name: true, ext: true, kind: true, size: true } },
      messages: { orderBy: { id: "asc" }, select: { chapterId: true, id: true, role: true, content: true } },
    },
  });
  if (!course) notFound();

  const chatByChapter: Record<string, ChatMsg[]> = {};
  for (const m of course.messages) {
    (chatByChapter[m.chapterId] ??= []).push({ id: m.id, role: m.role, content: m.content });
  }

  return (
    <Workbench
      course={{ id: course.id, name: course.name }}
      chapters={course.chapters}
      files={course.files}
      chatByChapter={chatByChapter}
    />
  );
}
