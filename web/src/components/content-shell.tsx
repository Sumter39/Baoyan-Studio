"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";

/** 经历库 / 奖励库是宽表格，容器与顶栏都按此放宽 */
export function isWideRoute(pathname: string) {
  return pathname.startsWith("/experience") || pathname.startsWith("/awards");
}

/** 内容宽度壳：经历库 / 奖励库是宽表格，单独放宽容器 */
export function ContentShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <div
      className={`@container/page mx-auto flex w-full flex-col gap-4 px-3 pb-10 lg:px-6 ${
        isWideRoute(pathname) ? "max-w-[1600px]" : "max-w-screen-xl"
      }`}
    >
      {children}
    </div>
  );
}
