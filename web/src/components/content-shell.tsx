"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";

/** 经历库 / 奖励库是宽表格，容器与顶栏都按此放宽 */
export function isWideRoute(pathname: string) {
  return pathname.startsWith("/experience") || pathname.startsWith("/awards");
}

/** 内容宽度壳：经历库 / 奖励库是宽表格，单独放宽容器；AI 文书工作台锁满高度不滚动 */
export function ContentShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const wide = isWideRoute(pathname);
  const workbench = pathname.startsWith("/statement");
  return (
    <div
      className={`@container/page mx-auto flex w-full flex-col gap-4 px-3 lg:px-6 ${
        workbench ? "h-full pb-3 lg:pb-4" : "pb-10"
      } ${wide ? "max-w-[1600px]" : "max-w-screen-xl"}`}
    >
      {children}
    </div>
  );
}
