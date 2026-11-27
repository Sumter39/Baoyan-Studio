import { Suspense } from "react";
import { connection } from "next/server";
import { prisma } from "@/lib/prisma";
import { CourseHomeClient } from "@/features/courses/home/course-home-client";
import { CourseHomeSkeleton } from "./skeleton";
import type { CourseSummary } from "@/features/courses/home/types";

// instant 导航：骨架 shell 立即出现，课程数据在 Suspense 内流式填充（外壳与动态数据分离）
export const instant = true;

export const metadata = { title: "课程主页 · 保研 Studio" };

export default function CoursesPage() {
  return (
    <Suspense fallback={<CourseHomeSkeleton />}>
      <CourseHomeSection />
    </Suspense>
  );
}

async function CourseHomeSection() {
  await connection();
  const courses = await prisma.learnCourse.findMany({
    orderBy: { updatedAt: "desc" },
    select: {
      id: true,
      name: true,
      updatedAt: true,
      pinned: true,
      archivedAt: true,
      _count: { select: { chapters: true, files: { where: { kind: "courseware" } } } },
    },
  });
  const summaries: CourseSummary[] = courses.map((c) => ({
    id: c.id,
    name: c.name,
    updatedAt: c.updatedAt.toISOString(),
    pinned: c.pinned,
    archived: c.archivedAt != null,
    chapters: c._count.chapters,
    courseware: c._count.files,
  }));
  return <CourseHomeClient courses={summaries} />;
}
