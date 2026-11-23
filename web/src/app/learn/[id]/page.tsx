import { connection } from "next/server";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { parseIntro } from "@/features/courses/md";
import type { ExecEntry, ThoughtSeg } from "@/lib/ai/agent/types";
import type { CourseChatMsg, CourseThread } from "@/features/courses/chat/use-course-chat";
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
      messages: { orderBy: { id: "asc" }, select: { threadId: true, chapterId: true, id: true, role: true, content: true, meta: true, createdAt: true } },
      threads: { orderBy: { updatedAt: "desc" }, select: { id: true, chapterId: true, title: true, updatedAt: true, _count: { select: { messages: { where: { role: "user" } } } } } },
      versions: { select: { id: true } },
    },
  });
  if (!course) notFound();

  // 消息按线程分组（右栏一次只显示一个线程）
  const chatByThread: Record<string, CourseChatMsg[]> = {};
  for (const m of course.messages) {
    if (m.threadId == null) continue;
    const meta = (m.meta ?? null) as { exec?: ExecEntry[]; thoughtSegs?: ThoughtSeg[]; docEdit?: { prev: string; next: string } } | null;
    (chatByThread[m.threadId] ??= []).push({
      id: m.id,
      role: m.role === "assistant" || m.role === "system" ? m.role : "user",
      content: m.content,
      at: m.createdAt.toISOString(),
      ...(meta?.exec ? { exec: meta.exec } : {}),
      ...(meta?.thoughtSegs ? { thoughtSegs: meta.thoughtSegs } : {}),
      ...(meta?.docEdit ? { docEdit: meta.docEdit } : {}),
    });
  }

  const threads: CourseThread[] = course.threads.map((t) => ({
    id: t.id,
    chapterId: t.chapterId,
    title: t.title,
    at: t.updatedAt.toISOString(),
    rounds: t._count.messages,
  }));

  // 各章默认活跃线程 = 最新有消息的线程（全空则最新线程）
  const latestThreadByChapter: Record<string, number> = {};
  for (const t of [...course.threads].sort((a, b) => a.updatedAt.getTime() - b.updatedAt.getTime())) {
    latestThreadByChapter[t.chapterId] = t.id;
  }
  for (const t of [...course.threads].sort((a, b) => a.updatedAt.getTime() - b.updatedAt.getTime())) {
    if ((chatByThread[t.id]?.length ?? 0) > 0) latestThreadByChapter[t.chapterId] = t.id;
  }

  // 版本图谱入口的角标：课程版本数
  const versionCount = course.versions.length;

  return (
    <Workbench
      course={{ id: course.id, name: course.name }}
      md={course.md}
      intro={parseIntro(course.md)}
      chapters={course.chapters}
      files={course.files}
      chatByThread={chatByThread}
      threads={threads}
      latestThreadByChapter={latestThreadByChapter}
      versionCount={versionCount}
    />
  );
}
