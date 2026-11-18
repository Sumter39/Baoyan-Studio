import Link from "next/link";
import { connection } from "next/server";
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronRight,
  CircleAlert,
  FileText,
  Flame,
  Layers,
  RotateCw,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { DemoCourse } from "./demo-data";
import { courseStats, demoCourses, demoStudy, flatPoints, wrongQuestions } from "./demo-data";
import { DemoBadge, UploadHomeTile } from "./learn-upload";

export const metadata = { title: "课程学习 · 保研 Studio" };

const pill = "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] leading-4";

function chapterDot(course: DemoCourse, chapterId: string) {
  const points = course.chapters.find((c) => c.id === chapterId)?.sections.flatMap((s) => s.points);
  if (!points?.length) return "bg-neutral-300";
  const mastered = points.filter((p) => p.mastery === "mastered").length;
  if (mastered === points.length) return "bg-emerald-500";
  if (mastered > 0 || points.some((p) => p.mastery === "learning")) return "bg-amber-400";
  return "bg-neutral-300";
}

export default async function LearnPage() {
  // 「今日」卡要用当前星期，显式声明按请求时渲染（Next 16 预渲染期禁止 new Date()）
  await connection();
  const rows = demoCourses.map((course) => ({ course, stats: courseStats(course) }));
  const totals = rows.reduce(
    (acc, { course, stats }) => ({
      points: acc.points + stats.points,
      wrong: acc.wrong + wrongQuestions(course.questions, course.attempts).length,
      mastered: acc.mastered + stats.mastered,
    }),
    { points: 0, wrong: 0, mastered: 0 },
  );
  const due = demoCourses.reduce((n, c) => n + c.review.length, 0);
  // 周一为一周起点；weekHeat 是静态演示值，仅今天位置随真实星期变化
  const todayIdx = (new Date().getDay() + 6) % 7;
  const weekLabels = ["一", "二", "三", "四", "五", "六", "日"];

  const primary = rows.find((r) => r.course.status === "ready") ?? rows[0];
  const primaryPoints = flatPoints(primary.course);
  const next = primaryPoints.find((x) => x.point.mastery !== "mastered") ?? primaryPoints[0];
  const primaryPercent = Math.round((primary.stats.mastered / primary.stats.points) * 100);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-[24px] font-semibold leading-8 tracking-[-0.02em] text-[#171717]">
              课程主页
            </h1>
            <DemoBadge />
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] text-neutral-500">
            <span className="inline-flex items-center gap-1">
              <BookOpen className="h-3.5 w-3.5" />
              {demoCourses.length} 门
            </span>
            <span className="inline-flex items-center gap-1">
              <Layers className="h-3.5 w-3.5" />
              {totals.points} 个知识点
            </span>
            <span className="inline-flex items-center gap-1">
              <Check className="h-3 w-3 text-emerald-500" />
              {totals.mastered} 已掌握
            </span>
            {totals.wrong > 0 ? (
              <span className="inline-flex items-center gap-1">
                <CircleAlert className="h-3.5 w-3.5 text-red-400" />
                {totals.wrong} 道错题
              </span>
            ) : null}
          </div>
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-3">
        <Link
          href={`/learn/${primary.course.id}?scene=card&point=${next.point.id}`}
          className="group relative flex min-h-[120px] items-center gap-4 overflow-hidden rounded-2xl bg-neutral-900 px-5 py-4 text-white transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[0_8px_24px_#0000001f] lg:col-span-2"
        >
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/10">
            <BookOpen className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-[11px] text-white/50">
              <span className="truncate">{primary.course.name}</span>
              <span className="text-white/25">·</span>
              <span className="shrink-0">{next.chapter.title}</span>
            </p>
            <p className="mt-1 truncate text-[16px] font-medium leading-6">{next.point.title}</p>
            <div className="mt-2.5 flex items-center gap-2">
              <div className="h-1 w-32 overflow-hidden rounded-full bg-white/15">
                <div
                  className="h-full rounded-full bg-emerald-400 transition-[width] duration-500"
                  style={{ width: `${primaryPercent}%` }}
                />
              </div>
              <span className="text-[10px] tabular-nums text-white/50">
                {primary.stats.mastered}/{primary.stats.points}
              </span>
            </div>
          </div>
          <span
            aria-hidden
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/5 transition-all duration-300 group-hover:border-white group-hover:bg-white group-hover:text-neutral-900"
          >
            <ArrowRight className="h-4 w-4" />
          </span>
        </Link>

        <div className="flex flex-col rounded-2xl border border-neutral-200 bg-white px-4 py-3.5">
          <p className="text-[11px] font-medium text-neutral-500">今日</p>
          <div className="mt-2 flex flex-1 flex-col justify-center gap-1">
            <Link
              href={`/learn/${primary.course.id}?scene=review`}
              className="group flex items-center gap-2.5 rounded-lg px-1.5 py-1.5 transition-colors duration-300 hover:bg-neutral-50"
            >
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-blue-50 text-blue-500">
                <RotateCw className="h-3.5 w-3.5" />
              </span>
              <span className="min-w-0 flex-1 text-[12px] text-neutral-600 group-hover:text-neutral-900">
                待复习
              </span>
              <span className="text-[15px] font-semibold tabular-nums text-[#171717]">{due}</span>
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-neutral-300 transition-transform duration-300 group-hover:translate-x-0.5 group-hover:text-neutral-600" />
            </Link>
            <Link
              href={`/learn/${primary.course.id}?scene=quiz&mode=wrong`}
              className="group flex items-center gap-2.5 rounded-lg px-1.5 py-1.5 transition-colors duration-300 hover:bg-neutral-50"
            >
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-red-50 text-red-400">
                <CircleAlert className="h-3.5 w-3.5" />
              </span>
              <span className="min-w-0 flex-1 text-[12px] text-neutral-600 group-hover:text-neutral-900">
                错题
              </span>
              <span className="text-[15px] font-semibold tabular-nums text-[#171717]">
                {totals.wrong}
              </span>
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-neutral-300 transition-transform duration-300 group-hover:translate-x-0.5 group-hover:text-neutral-600" />
            </Link>
          </div>
          <div className="mt-2 flex items-center justify-between border-t border-neutral-150 pt-2.5">
            <span className="inline-flex items-center gap-1 text-[11px] text-neutral-500">
              <Flame className="h-3.5 w-3.5 text-orange-400" />
              连续
              <span className="font-semibold tabular-nums text-[#171717]">{demoStudy.streak}</span>
              天
            </span>
            <div className="flex items-end gap-1">
              {demoStudy.weekHeat.map((n, i) => (
                <span key={i} className="flex flex-col items-center gap-0.5">
                  <span
                    className={cn(
                      "h-1.5 w-1.5 rounded-full",
                      i === todayIdx ? "bg-neutral-900" : n > 0 ? "bg-blue-400" : "bg-neutral-200",
                    )}
                  />
                  <span
                    className={cn(
                      "text-[9px] leading-3",
                      i === todayIdx ? "font-medium text-neutral-700" : "text-neutral-300",
                    )}
                  >
                    {weekLabels[i]}
                  </span>
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {rows.map(({ course, stats }) => {
          const percent = Math.round((stats.mastered / stats.points) * 100);
          return (
            <Link
              key={course.id}
              href={`/learn/${course.id}?scene=home`}
              className="group flex min-h-[218px] flex-col rounded-2xl border border-neutral-200 bg-white transition-all duration-300 hover:-translate-y-0.5 hover:border-neutral-300 hover:shadow-[0_4px_16px_#0000000a]"
            >
              <div className="flex items-start gap-3 p-5 pb-4">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-neutral-900 text-white">
                  <BookOpen className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <h2 className="truncate text-[15px] font-semibold text-[#171717]">{course.name}</h2>
                    <span
                      className={cn(
                        pill,
                        "shrink-0",
                        course.status === "ready"
                          ? "border border-emerald-200 bg-emerald-50 text-emerald-700"
                          : "border border-blue-100 bg-blue-50 text-blue-700",
                      )}
                    >
                      {course.status === "ready" ? "已生成" : "大纲"}
                    </span>
                  </div>
                  <p className="mt-1 truncate text-[11px] text-neutral-500">
                    {course.school} · {course.major}
                  </p>
                </div>
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-neutral-300 transition-all duration-300 group-hover:bg-neutral-100 group-hover:text-neutral-700">
                  <ArrowRight className="h-3.5 w-3.5" />
                </span>
              </div>

              <div className="px-5">
                <div className="flex items-center justify-between text-[10px] text-neutral-400">
                  <span className="inline-flex items-center gap-1">
                    <Check className="h-3 w-3 text-emerald-500" />
                    已掌握
                    <span className="tabular-nums text-neutral-500">
                      {stats.mastered}/{stats.points}
                    </span>
                  </span>
                  <span className="tabular-nums">{percent}%</span>
                </div>
                <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-neutral-100">
                  <div
                    className="h-full rounded-full bg-emerald-500 transition-[width] duration-500"
                    style={{ width: `${percent}%` }}
                  />
                </div>

                <div className="mt-3 flex flex-wrap gap-1">
                  {course.chapters.map((chapter) => {
                    return (
                      <span
                        key={chapter.id}
                        className="inline-flex items-center gap-1.5 rounded-md bg-neutral-50 px-2 py-1 text-[11px] leading-4 text-neutral-600"
                      >
                        <span className={cn("h-1 w-1 shrink-0 rounded-full", chapterDot(course, chapter.id))} />
                        {chapter.title}
                      </span>
                    );
                  })}
                </div>
              </div>

              <div className="mt-auto flex items-center gap-3 border-t border-neutral-150 px-5 py-3 text-[11px] text-neutral-500">
                <span className="inline-flex items-center gap-1" title="章节">
                  <Layers className="h-3.5 w-3.5" />
                  {stats.chapters}
                </span>
                <span className="inline-flex items-center gap-1" title="课件">
                  <FileText className="h-3.5 w-3.5" />
                  {course.files.length}
                </span>
                <span className="inline-flex items-center gap-1" title="页数">
                  <BookOpen className="h-3.5 w-3.5" />
                  {stats.pages}
                </span>
                {stats.wrong > 0 ? (
                  <span className="ml-auto inline-flex items-center gap-1 rounded bg-red-50 px-1.5 py-0.5 text-red-600">
                    <CircleAlert className="h-3 w-3" />
                    {stats.wrong}
                  </span>
                ) : (
                  <span className="ml-auto text-neutral-400">{course.updated}</span>
                )}
              </div>
            </Link>
          );
        })}

        <UploadHomeTile />
      </div>
    </div>
  );
}
