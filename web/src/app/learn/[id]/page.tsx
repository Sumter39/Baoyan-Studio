import { Suspense } from "react";
import { connection } from "next/server";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { parseIntro } from "@/features/courses/md";
import { parseCourseFileMapping } from "@/features/courses/server/file-mapping";
import type { ExecEntry, ThoughtSeg } from "@/lib/ai/agent/types";
import type { CourseChatMsg, CourseThread } from "@/features/courses/chat/use-course-chat";
import { Workbench } from "@/features/courses/workbench";
import { WorkbenchSkeleton } from "./skeleton";
import { PANE_LAYOUT_COOKIE_KEY, parsePaneLayoutCookie } from "@/lib/pane-layout-cookie";

// page 本体只包含预渲染的骨架 shell，动态数据（connection + prisma）全部在 Suspense 内：
// 导航时骨架立即出现、数据流式填充（instant navigation）。layout 的动态侧栏不参与 page segment 的重建
export const instant = true;

/** 动态数据体：connection + prisma。点击课程导航时先渲染上方 Suspense 的骨架 shell（cacheComponents 下 shell 可预渲染），
 *  这里完成后整块替换成真实工作台，消除「点了没反应」的空窗 */
async function CourseWorkbench({ idPromise }: { idPromise: Promise<{ id: string }> }) {
  // 工作台要显示课程的最新状态，显式声明按请求时渲染
  await connection();
  // 布局 cookie 快照：SSR 首帧直出上次的三栏布局（无 cookie 用默认布局）
  const layout = parsePaneLayoutCookie((await cookies()).get(PANE_LAYOUT_COOKIE_KEY)?.value);
  const { id } = await idPromise;
  const courseId = Number(id);
  if (!Number.isInteger(courseId)) notFound();

  const course = await prisma.learnCourse.findUnique({
    where: { id: courseId },
    include: {
      chapters: { orderBy: { order: "asc" }, select: { id: true, title: true, content: true } },
      files: { orderBy: { id: "asc" }, select: { id: true, name: true, ext: true, kind: true, size: true, meta: true, createdAt: true, generatedAt: true } },
      messages: { orderBy: { id: "asc" }, select: { threadId: true, contextChapterId: true, id: true, role: true, content: true, meta: true, createdAt: true } },
      threads: { orderBy: { updatedAt: "desc" }, select: { id: true, title: true, updatedAt: true, _count: { select: { messages: { where: { role: "user" } } } }, messages: { orderBy: { id: "desc" }, take: 1, select: { contextChapterId: true } } } },
      versions: { select: { action: true, words: true } },
    },
  });
  if (!course) notFound();

  // 消息按线程分组（右栏一次只显示一个线程）
  const chatByThread: Record<string, CourseChatMsg[]> = {};
  for (const m of course.messages) {
    if (m.threadId == null) continue;
    const meta = (m.meta ?? null) as {
      exec?: ExecEntry[];
      thoughtSegs?: ThoughtSeg[];
      docEdit?: { prev: string; next: string };
      quizAdded?: { count: number; questionIds: number[]; chapterId: number };
    } | null;
    (chatByThread[m.threadId] ??= []).push({
      id: m.id,
      role: m.role === "assistant" || m.role === "system" ? m.role : "user",
      content: m.content,
      at: m.createdAt.toISOString(),
      contextChapterId: m.contextChapterId,
      ...(meta?.exec ? { exec: meta.exec } : {}),
      ...(meta?.thoughtSegs ? { thoughtSegs: meta.thoughtSegs } : {}),
      ...(meta?.docEdit ? { docEdit: meta.docEdit } : {}),
      ...(meta?.quizAdded ? { quizAdded: meta.quizAdded } : {}),
    });
  }

  const threads: CourseThread[] = course.threads.map((t) => ({
    id: t.id,
    lastContextChapterId: t.messages[0]?.contextChapterId ?? null,
    title: t.title,
    at: t.updatedAt.toISOString(),
    rounds: t._count.messages,
  }));

  // 课件行状态：有来源映射（已生成过）= 已生成；管理页显示上传时间与生成时间（生成时间以库里的 generatedAt 为准）
  // 映射形态见 file-mapping.ts：chapters 保序，sections 空 = 整章归属
  const files = course.files.map((f) => {
    const mapping = f.kind === "courseware" ? parseCourseFileMapping(f.meta) : null;
    return {
      id: f.id,
      name: f.name,
      ext: f.ext,
      kind: f.kind,
      size: f.size,
      hasMapping: mapping != null,
      uploadedAt: f.createdAt.toISOString(),
      generatedAt: f.generatedAt?.toISOString() ?? null,
    };
  });

  // 版本图谱入口的角标：0 字旧种子不是用户动作，不显示也不计数
  const versionCount = course.versions.filter((v) => v.action !== "init" || v.words > 0).length;

  return (
    <Workbench
      layout={layout}
      course={{ id: course.id, name: course.name }}
      // 正文全文不随 SSR 载荷下发（长文可达数百 KB，是打开课程的主要开销）；编辑器进入时按需拉 /md 接口
      intro={parseIntro(course.md)}
      chapters={course.chapters}
      files={files}
      chatByThread={chatByThread}
      threads={threads}
      versionCount={versionCount}
    />
  );
}

export default function LearnCoursePage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<WorkbenchSkeleton />}>
      <CourseWorkbench idPromise={params} />
    </Suspense>
  );
}
