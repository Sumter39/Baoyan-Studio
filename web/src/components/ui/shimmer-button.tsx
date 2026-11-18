"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";

interface ShimmerButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  children: ReactNode;
}

/** Watermelon UI 的 Shimmer Button：本体是 primary 按钮，hover 时一道白光扫过。尺寸按本站按钮收紧 */
export function ShimmerButton({ children, className, ...props }: ShimmerButtonProps) {
  return (
    <button
      className={cn(
        "group relative flex h-8 shrink-0 items-center gap-1 overflow-hidden rounded-lg bg-neutral-900 px-2.5 text-[13px] font-medium text-white shadow-xs transition-[background-color,box-shadow] duration-300 hover:bg-neutral-800 hover:shadow-md disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <span className="relative z-10 flex items-center gap-1">{children}</span>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -translate-x-full bg-linear-to-r from-transparent via-white/20 to-transparent transition-transform duration-700 ease-out group-hover:translate-x-full"
      />
    </button>
  );
}
