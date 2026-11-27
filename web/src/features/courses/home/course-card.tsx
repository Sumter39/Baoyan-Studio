"use client";

import Link from "next/link";
import { Pin } from "lucide-react";
import { formatSessionTime } from "@/lib/writer";
import { cn } from "@/lib/utils";
import type { CourseSummary } from "./types";
import { CourseCardMenu } from "./course-card-menu";
import { getCourseLook } from "./course-look";

/** 课程卡片：list=列表行（标题左、时间右），grid=同色封面网格卡 */
export function CourseCard({
  course,
  list,
  renaming,
  renameText,
  onRenameChange,
  onRenameCommit,
  onRenameCancel,
  onRequestRename,
  onTogglePin,
  onArchive,
  onDelete,
}: {
  course: CourseSummary;
  list: boolean;
  renaming: boolean;
  renameText: string;
  onRenameChange: (value: string) => void;
  onRenameCommit: () => void;
  onRenameCancel: () => void;
  onRequestRename: (course: CourseSummary) => void;
  onTogglePin: (course: CourseSummary) => void;
  onArchive: (course: CourseSummary) => void;
  onDelete: (course: CourseSummary) => void;
}) {
  const look = getCourseLook(course.name);
  const Icon = look.icon;
  const menu = (
    <CourseCardMenu
      course={course}
      onRename={onRequestRename}
      onTogglePin={onTogglePin}
      onArchive={onArchive}
      onDelete={onDelete}
      className={cn(
        "pointer-events-none opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 max-sm:pointer-events-auto max-sm:opacity-100",
        list ? "right-0 top-1/2 -translate-y-1/2" : "bottom-3 right-3 bg-white/70 backdrop-blur-sm",
      )}
    />
  );

  if (list) {
    return (
      <div className="group relative grid min-h-[72px] grid-cols-[40px_minmax(0,1fr)_96px] items-center gap-4 rounded-xl border border-neutral-200/90 bg-white px-4 py-3 transition-[transform,box-shadow,border-color,background-color] duration-300 ease-out hover:-translate-y-0.5 hover:border-neutral-300 hover:shadow-[0_5px_18px_rgba(23,23,23,0.055)] sm:px-5">
        <Link href={`/learn/${course.id}`} aria-label={course.name} className="absolute inset-0 z-10 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60" />
        <span
          aria-hidden
          className="flex size-10 items-center justify-center rounded-[10px]"
          style={{ backgroundColor: look.ground, color: look.ink }}
        >
          <Icon className="size-5" strokeWidth={1.7} />
        </span>
        <span className="min-w-0 pointer-events-none">
          {renaming ? (
            <input
              autoFocus
              value={renameText}
              onChange={(event) => onRenameChange(event.target.value)}
              onBlur={onRenameCommit}
              onKeyDown={(event) => {
                if (event.key === "Enter") onRenameCommit();
                if (event.key === "Escape") onRenameCancel();
              }}
              className="relative z-20 h-8 w-full rounded-md border border-blue-300 bg-white px-2 text-[14px] font-semibold text-neutral-800 outline-none pointer-events-auto"
            />
          ) : (
            <span className="flex min-w-0 items-center gap-1.5 truncate text-[14px] font-semibold text-neutral-800">
              {course.pinned ? <Pin className="size-3 shrink-0 text-neutral-400" strokeWidth={1.8} aria-hidden="true" /> : null}
              <span className="truncate">{course.name}</span>
            </span>
          )}
        </span>
        <span className="relative flex h-8 items-center justify-end">
          <span className="whitespace-nowrap text-right text-[11px] tabular-nums text-neutral-500 transition-opacity group-hover:opacity-0 group-focus-within:opacity-0">{formatSessionTime(course.updatedAt)}</span>
          {menu}
        </span>
      </div>
    );
  }

  return (
    <div
      style={{ backgroundColor: look.ground }}
      className="group relative flex min-h-[188px] flex-col overflow-hidden rounded-2xl bg-white transition-[translate,box-shadow] duration-300 ease-out hover:-translate-y-0.5 hover:shadow-[0_8px_24px_rgba(23,23,23,0.065)]"
    >
      <Link href={`/learn/${course.id}`} aria-label={course.name} className="absolute inset-0 z-10 rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60" />
      <svg
        aria-hidden
        focusable="false"
        className="pointer-events-none absolute inset-0 z-10 size-full overflow-visible"
      >
        <rect
          x="0.2%"
          y="0.5%"
          width="99.6%"
          height="99%"
          rx="13"
          fill="none"
          stroke={look.edge}
          strokeWidth="1.5"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <span aria-hidden className="relative flex h-[92px] shrink-0 items-end justify-end overflow-hidden border-b-[1.5px] px-5 pb-3" style={{ backgroundColor: look.ground, color: look.ink, borderBottomColor: look.edge }}>
        <span
          aria-hidden
          className="absolute inset-0 opacity-[0.16]"
          style={{
            backgroundImage: "linear-gradient(to right, currentColor 1px, transparent 1px), linear-gradient(to bottom, currentColor 1px, transparent 1px)",
            backgroundSize: "24px 24px",
            maskImage: "linear-gradient(to right, black, transparent 78%)",
          }}
        />
        <span className="absolute left-5 top-4 text-[11px] font-semibold tabular-nums" style={{ color: look.ink }}>{formatSessionTime(course.updatedAt)}</span>
        <Icon className="relative -mb-2 -mr-2 size-[72px] opacity-70 transition-transform duration-300 group-hover:-translate-y-0.5" strokeWidth={1.15} />
      </span>
      <span className="flex min-w-0 flex-1 items-center bg-white px-5 py-5 pr-12 pointer-events-none">
        {renaming ? (
          <input
            autoFocus
            value={renameText}
            onChange={(event) => onRenameChange(event.target.value)}
            onBlur={onRenameCommit}
            onKeyDown={(event) => {
              if (event.key === "Enter") onRenameCommit();
              if (event.key === "Escape") onRenameCancel();
            }}
            className="relative z-20 h-8 w-full rounded-md border border-blue-300 bg-white px-2 text-[16px] font-semibold leading-[22px] text-neutral-800 outline-none pointer-events-auto"
          />
        ) : (
          <span className="flex min-w-0 items-start gap-1.5 line-clamp-2 text-[16px] font-semibold leading-[22px] tracking-[-0.015em] text-neutral-800">
            {course.pinned ? <Pin className="mt-1 size-3 shrink-0 text-neutral-400" strokeWidth={1.8} aria-hidden="true" /> : null}
            <span className="line-clamp-2">{course.name}</span>
          </span>
        )}
      </span>
      {menu}
    </div>
  );
}
