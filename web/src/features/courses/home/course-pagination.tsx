"use client";

import { Check, ChevronDown, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";
import { Select } from "@base-ui/react/select";
import type { ReactNode } from "react";
import { Tip } from "@/components/ui/tooltip";

function PaginationButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <Tip label={label}>
      <span className="inline-flex shrink-0" aria-label={label}>
        <button
          type="button"
          aria-label={label}
          onClick={onClick}
          disabled={disabled}
          className="inline-flex size-8 items-center justify-center rounded-lg border border-black/10 bg-white text-neutral-900 shadow-xs transition-colors hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {children}
        </button>
      </span>
    </Tip>
  );
}

/** 主区分页：总数、每页行数、页码与首末/前后页，边界禁用 */
export function CoursePagination({
  page,
  pageCount,
  pageSize,
  total,
  unit = "门",
  pageSizeOptions = [6, 9, 12],
  onPageChange,
  onPageSizeChange,
}: {
  page: number;
  pageCount: number;
  pageSize: number;
  total: number;
  unit?: string;
  pageSizeOptions?: number[];
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
}) {
  if (!total) return null;
  return (
    <div className="mt-5 flex flex-wrap items-center justify-between gap-3 px-2 sm:flex-nowrap sm:gap-0">
      <span className="flex-1 text-sm font-normal text-neutral-500 tabular-nums">共 {total} {unit}</span>
      <div className="flex flex-wrap items-center gap-6 lg:gap-8">
        <div className="flex items-center gap-2 text-sm font-medium text-neutral-900">
          <span>每页行数</span>
          <Select.Root
            value={pageSize}
            onValueChange={(value) => {
              if (value == null) return;
              onPageSizeChange(value);
            }}
            modal={false}
          >
            <Select.Trigger
              aria-label="每页行数"
              className="flex h-9 w-[70px] items-center justify-between gap-1 rounded-[8px] border border-black/10 bg-white py-2 pl-3 pr-2 text-sm font-normal text-neutral-900 shadow-xs outline-none focus:border-neutral-400"
            >
              <Select.Value />
              <Select.Icon>
                <ChevronDown className="size-4 text-neutral-500 opacity-50" strokeWidth={2} />
              </Select.Icon>
            </Select.Trigger>
            <Select.Portal>
              <Select.Positioner side="top" align="center" alignItemWithTrigger={false} sideOffset={4}>
                <Select.Popup className="z-50 min-w-32 origin-[var(--transform-origin)] overflow-hidden rounded-[8px] border border-neutral-200 bg-white text-neutral-900 shadow-md duration-150 ease-[ease] data-[open]:animate-in data-[open]:fade-in-0 data-[open]:zoom-in-95 data-[side=top]:slide-in-from-bottom-2 data-[closed]:animate-out data-[closed]:fade-out-0 data-[closed]:zoom-out-95">
                  <Select.List className="max-h-[min(20rem,var(--available-height))] overflow-y-auto p-1">
                    {pageSizeOptions.map((size) => (
                      <Select.Item
                        key={size}
                        value={size}
                        className="relative flex h-8 w-full cursor-default select-none items-center rounded-[6px] py-1.5 pr-8 pl-2 text-sm text-neutral-900 outline-none data-[highlighted]:bg-neutral-100 data-[selected]:bg-neutral-100"
                      >
                        <Select.ItemText>{size}</Select.ItemText>
                        <Select.ItemIndicator className="absolute right-2 flex size-4 items-center justify-center text-neutral-600">
                          <Check className="size-4" strokeWidth={2} />
                        </Select.ItemIndicator>
                      </Select.Item>
                    ))}
                  </Select.List>
                </Select.Popup>
              </Select.Positioner>
            </Select.Portal>
          </Select.Root>
        </div>
        <span className="flex w-[100px] justify-center text-sm font-medium text-neutral-900 tabular-nums">第 {page} / {pageCount} 页</span>
        <div className="flex items-center gap-2">
          <PaginationButton label="第一页" onClick={() => onPageChange(1)} disabled={page <= 1}>
            <ChevronsLeft className="size-4" />
          </PaginationButton>
          <PaginationButton label="上一页" onClick={() => onPageChange(page - 1)} disabled={page <= 1}>
            <ChevronLeft className="size-4" />
          </PaginationButton>
          <PaginationButton label="下一页" onClick={() => onPageChange(page + 1)} disabled={page >= pageCount}>
            <ChevronRight className="size-4" />
          </PaginationButton>
          <PaginationButton label="最后一页" onClick={() => onPageChange(pageCount)} disabled={page >= pageCount}>
            <ChevronsRight className="size-4" />
          </PaginationButton>
        </div>
      </div>
    </div>
  );
}
