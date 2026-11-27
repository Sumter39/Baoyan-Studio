"use client";

import { ArrowDown, CaseSensitive, Clock3 } from "lucide-react";
import { Popover } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import type { CourseSortDirection, CourseSortField } from "./types";

const SORT_LABELS: Record<CourseSortField, string> = {
  updatedAt: "更新时间",
  name: "课程名称",
};

function SortFieldMenu({
  sortBy,
  onSortByChange,
  close,
}: {
  sortBy: CourseSortField;
  onSortByChange: (value: CourseSortField) => void;
  close: () => void;
}) {
  return (
    <div role="menu" aria-label="排序字段">
      {([
        { value: "updatedAt", label: "更新时间", icon: Clock3 },
        { value: "name", label: "课程名称", icon: CaseSensitive },
      ] as const).map(({ value, label, icon: Icon }) => (
        <button
          key={value}
          type="button"
          role="menuitemradio"
          aria-checked={sortBy === value}
          onClick={() => {
            onSortByChange(value);
            close();
          }}
          className={cn(
            "flex h-9 w-full items-center gap-1.5 rounded px-2.5 py-1.5 text-left text-[12.5px] leading-4 transition-colors duration-150 hover:bg-neutral-100",
            sortBy === value && "bg-blue-50 font-medium text-blue-700",
          )}
        >
          <Icon className={cn("size-[15px] shrink-0 self-center", sortBy === value ? "text-blue-600" : "text-neutral-500")} />
          <span className="flex-1 self-center leading-4">{label}</span>
        </button>
      ))}
    </div>
  );
}

/** 主区工具栏的排序控件：字段下拉 + 升降序按钮 */
export function CourseSortControl({
  sortBy,
  direction,
  onSortByChange,
  onDirectionChange,
}: {
  sortBy: CourseSortField;
  direction: CourseSortDirection;
  onSortByChange: (value: CourseSortField) => void;
  onDirectionChange: () => void;
}) {
  return (
    <div className="flex h-10 rounded-[9px] border border-neutral-200 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
      <Popover
        summaryAriaLabel={`排序字段：${SORT_LABELS[sortBy]}`}
        summaryClass="flex h-full w-[104px] flex-none items-center gap-1.5 rounded-l-[8px] px-3 text-[12.5px] font-medium text-neutral-700 transition-colors hover:bg-neutral-50"
        panelClass="w-full min-w-0 rounded-md p-1"
        align="left"
        summary={
          <>
            {sortBy === "updatedAt" ? <Clock3 className="size-[17px] shrink-0 text-neutral-500" /> : <CaseSensitive className="size-[17px] shrink-0 text-neutral-500" />}
            <span>{SORT_LABELS[sortBy]}</span>
          </>
        }
      >
        {(close) => <SortFieldMenu sortBy={sortBy} onSortByChange={onSortByChange} close={close} />}
      </Popover>
      <button
        type="button"
        aria-label={`当前${direction === "desc" ? "降序" : "升序"}，点击切换为${direction === "desc" ? "升序" : "降序"}`}
        onClick={onDirectionChange}
        className="flex w-10 shrink-0 items-center justify-center rounded-r-[8px] border-l border-neutral-200 text-neutral-600 transition-colors hover:bg-neutral-50"
      >
        <ArrowDown className={cn("size-[17px] transition-transform duration-300 ease-out", direction === "asc" && "rotate-180")} />
      </button>
    </div>
  );
}

/** 排序方向箭头：12 视窗自绘（圆头短杆），比 24 视窗的 lucide 箭头更致密，小字号下不糊；
 *  升序整体翻转，与主页工具栏的旋转语义一致 */
function SortArrow({ asc }: { asc: boolean }) {
  return (
    <svg
      viewBox="0 0 12 12"
      aria-hidden="true"
      className={cn(
        "size-3 shrink-0 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]",
        asc && "rotate-180",
      )}
    >
      <path
        d="M6 2v7.2M2.8 6.3 6 9.5l3.2-3.2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** 侧栏课程列表头的只读排序指示：一行小字说明当前排序字段与方向（该组无组名；改排序在课程主页工具栏） */
export function CourseNavSortIndicator({ sortBy, direction }: { sortBy: CourseSortField; direction: CourseSortDirection }) {
  const asc = direction === "asc";
  return (
    <span
      className="inline-flex items-center gap-1 text-[11.5px] leading-none text-neutral-400"
      aria-label={`按${SORT_LABELS[sortBy]}${asc ? "升序" : "降序"}排列`}
    >
      <span>{SORT_LABELS[sortBy]}</span>
      <SortArrow asc={asc} />
    </span>
  );
}
