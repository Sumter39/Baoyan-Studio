import Link from "next/link";
import { connection } from "next/server";
import { BookOpen, FileText, ListTree } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { CourseUploadTile } from "@/features/courses/upload";

// 列表跟随建课/删课即时变化，显式声明按请求时渲染
export const instant = false;

export const metadata = { title: "课程主页 · 保研 Studio" };

export default async function CoursesPage() {
  await connection();
  const courses = await prisma.learnCourse.findMany({
    orderBy: { updatedAt: "desc" },
    select: {
      id: true,
      name: true,
      updatedAt: true,
      _count: { select: { chapters: true, files: { where: { kind: "courseware" } } } },
    },
  });

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-end justify-between gap-4">
        <h1 className="text-[24px] font-semibold leading-8 tracking-[-0.02em] text-[#171717]">课程主页</h1>
        {courses.length > 0 ? (
          <p className="text-[11px] text-neutral-500">{courses.length} 门</p>
        ) : null}
      </div>

      {courses.length === 0 ? (
        <p className="text-[12px] text-neutral-400">还没有课程，上传一份复习资料（MD）开课</p>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {courses.map((c) => (
          <Link
            key={c.id}
            href={`/learn/${c.id}`}
            className="group flex min-h-[150px] flex-col rounded-2xl border border-neutral-200 bg-white transition-all duration-300 hover:-translate-y-0.5 hover:border-neutral-300 hover:shadow-[0_4px_16px_#0000000a]"
          >
            <div className="flex items-start gap-3 p-5 pb-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-neutral-900 text-white">
                <BookOpen className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-[15px] font-semibold text-[#171717]">{c.name}</h2>
                <p className="mt-1 text-[11px] text-neutral-400">
                  {new Date(c.updatedAt).toLocaleDateString("zh-CN")}
                </p>
              </div>
            </div>
            <div className="mt-auto flex items-center gap-4 border-t border-neutral-150 px-5 py-3 text-[11px] text-neutral-500">
              <span className="inline-flex items-center gap-1">
                <ListTree className="h-3.5 w-3.5" />
                {c._count.chapters} 章
              </span>
              <span className="inline-flex items-center gap-1">
                <FileText className="h-3.5 w-3.5" />
                {c._count.files} 课件
              </span>
            </div>
          </Link>
        ))}

        <CourseUploadTile />
      </div>
    </div>
  );
}
