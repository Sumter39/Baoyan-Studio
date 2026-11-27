"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";

/** 经历库 / 奖励库是宽表格，容器与顶栏都按此放宽 */
export function isWideRoute(pathname: string) {
  return pathname.startsWith("/experience") || pathname.startsWith("/awards");
}

/**
 * 内容宽度壳：经历库 / 奖励库是宽表格，单独放宽容器。
 * 高度三态（父层是 flex 列，flex-1 拿到确定高度；内容超高时自然长高，交外层滚动）：
 * - AI 文书 / 课程工作台：撑满视口高度不滚动，不限宽铺满（/learn 主页自身带滚动）；
 * - 院校总览：撑满（日历弹性高度按剩余空间均分），上 12 下 24 呼吸位；
 * - 材料库：上 12——新建文件行与上方顶栏留出呼吸位，不再贴顶；
 * - 其余页面：上 24 下 40 留白（导师页对话栏 fixed top 需与工具行上缘对齐，改 pt 要联动）。
 */
export function ContentShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const wide = isWideRoute(pathname);
  // 课程主页（/learn 精确路由）：页面自带完整宽度的 64px 页头与内容容器，壳不给留白也不限宽；
  // min-h-full（而非固定高度）让页内 sticky 页头在整个滚动范围内生效，内容超高时交外层 [data-scroll-root] 滚动
  const courseHome = pathname === "/learn";
  const workbench =
    pathname.startsWith("/statement") ||
    pathname.startsWith("/learn");

  const overview = pathname === "/targets";
  const materials = pathname.startsWith("/materials");
  return (
    <div
      className={`@container/page mx-auto flex w-full flex-col ${
        courseHome
          ? "min-h-full flex-none"
          : `gap-4 px-3 lg:px-6 ${
              workbench
                ? "min-h-0 flex-1 pb-3 pt-2.5 lg:pb-4 lg:pt-3"
                : overview
                  ? "flex-1 pb-6 pt-3"
                  : materials
                    ? "flex-1 pb-10 pt-3"
                    : "flex-1 pb-10 pt-6"
            }`
      } ${courseHome || workbench ? "" : wide ? "max-w-[1600px]" : "max-w-screen-xl"}`}
    >
      {children}
    </div>
  );
}
