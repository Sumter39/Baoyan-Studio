"use client";

import { Archive, MoreHorizontal, PenLine, Pin, PinOff, Trash2 } from "lucide-react";
import { Popover } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import type { CourseSummary } from "./types";

/** 卡片操作菜单：重命名 / 置顶 / 存档 / 删除（删除有二次确认） */
export function CourseCardMenu({
  course,
  className,
  onRename,
  onTogglePin,
  onArchive,
  onDelete,
}: {
  course: CourseSummary;
  className?: string;
  onRename: (course: CourseSummary) => void;
  onTogglePin: (course: CourseSummary) => void;
  onArchive: (course: CourseSummary) => void;
  onDelete: (course: CourseSummary) => void;
}) {
  const itemClass = "flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[12.5px] font-medium text-neutral-700 outline-none transition-colors duration-150 hover:bg-neutral-50 hover:text-neutral-900 focus-visible:bg-neutral-50";

  return (
    <div className={cn("absolute z-20", className)}>
      <Popover
        summaryAriaLabel={`${course.name}更多操作`}
        summaryClass="flex size-8 items-center justify-center rounded-lg text-neutral-400 outline-none transition-colors hover:bg-white/80 hover:text-neutral-800 focus-visible:bg-white/80 focus-visible:text-neutral-800 focus-visible:ring-2 focus-visible:ring-black/40"
        panelClass="w-36 rounded-[14px]! p-1.5"
        align="right"
        side="right"
        portal
        summary={<MoreHorizontal size={16} aria-hidden="true" />}
      >
        {(close) => (
          <div role="menu" aria-label={`${course.name}操作`}>
            <button type="button" role="menuitem" onClick={() => { onRename(course); close(); }} className={itemClass}>
              <PenLine size={14} className="text-neutral-400" aria-hidden="true" />
              重命名
            </button>
            <button type="button" role="menuitem" onClick={() => { onTogglePin(course); close(); }} className={itemClass}>
              {course.pinned ? <PinOff size={14} className="text-neutral-400" aria-hidden="true" /> : <Pin size={14} className="text-neutral-400" aria-hidden="true" />}
              {course.pinned ? "取消置顶" : "置顶"}
            </button>
            <button type="button" role="menuitem" onClick={() => { onArchive(course); close(); }} className={itemClass}>
              <Archive size={14} className="text-neutral-400" aria-hidden="true" />
              存档
            </button>
            <div className="mx-1 my-1 h-px bg-neutral-200/70" />
            <button type="button" role="menuitem" onClick={() => { onDelete(course); close(); }} className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[12.5px] font-medium text-red-600 outline-none transition-colors duration-150 hover:bg-red-50 focus-visible:bg-red-50">
              <Trash2 size={14} aria-hidden="true" />
              删除
            </button>
          </div>
        )}
      </Popover>
    </div>
  );
}
