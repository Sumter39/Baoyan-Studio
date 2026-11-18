"use client";

import { usePathname } from "next/navigation";
import { Suspense, useEffect, useRef, useState, type CSSProperties } from "react";
import { AppRail } from "@/features/shell/app-rail";
import { NavPanel } from "@/features/shell/nav-panel";

export type AreaKey =
  | "profile"
  | "materials"
  | "targets"
  | "advisors"
  | "statement"
  | "learn"
  | "ai";

export function currentAreaOf(pathname: string): AreaKey | null {
  if (pathname.startsWith("/profile")) return "profile";
  // 经历库 / 奖励库归入材料库（事实源）
  if (
    pathname.startsWith("/materials") ||
    pathname.startsWith("/experience") ||
    pathname.startsWith("/awards")
  )
    return "materials";
  if (pathname.startsWith("/targets")) return "targets";
  if (pathname.startsWith("/advisors")) return "advisors";
  if (pathname.startsWith("/statement")) return "statement";
  if (pathname.startsWith("/learn")) return "learn";
  if (pathname.startsWith("/ai")) return "ai";
  // 概览已删除：根路径与其余页面无抽屉，侧栏收成纯图标轨
  return null;
}

export function AppSidebar({
  name,
  counts,
  learnCourses,
}: {
  name: string;
  /** 每个文件夹的文档组数，显示在抽屉里文件夹名右侧 */
  counts: Record<string, number>;
  /** 课程清单（课程学习分区用） */
  learnCourses: { id: number; name: string }[];
}) {
  const pathname = usePathname();
  // 乐观分区：点击侧栏图标立即切换高亮与抽屉，不等路由提交（RSC 往返/编译期间界面不再停住）
  const [optimisticArea, setOptimisticArea] = useState<AreaKey | null>(null);
  const currentArea = optimisticArea ?? currentAreaOf(pathname);
  // 窄窗口（<lg）下侧栏默认移出屏幕；开合由顶栏左上角的菜单按钮控制（sidebar:toggle 事件）
  const [mobileOpen, setMobileOpen] = useState(false);
  // 宽屏抽屉开合：null = 跟随路由（有分区就展开）；true/false = 用户点了 logo 手动指定
  const [panelOverride, setPanelOverride] = useState<boolean | null>(null);
  // 记住最后访问的分区，回到没有分区的页面（如首页）时 logo 仍能展开上一次的面板
  const lastArea = useRef<AreaKey | null>(null);
  if (currentArea) lastArea.current = currentArea;

  const expanded = panelOverride ?? currentArea !== null;
  const panelArea = currentArea ?? lastArea.current ?? "materials";

  // 路由变化后自动收起
  useEffect(() => setMobileOpen(false), [pathname]);
  // 进入新页面时恢复成跟随路由的默认开合，并清掉乐观分区
  useEffect(() => {
    setPanelOverride(null);
    setOptimisticArea(null);
  }, [pathname]);

  // 顶栏菜单按钮的开合指令
  useEffect(() => {
    const handler = () => setMobileOpen((v) => !v);
    window.addEventListener("sidebar:toggle", handler);
    return () => window.removeEventListener("sidebar:toggle", handler);
  }, []);

  /** logo 点击：宽屏切抽屉，窄屏切遮罩抽屉 */
  const togglePanel = () => {
    if (window.matchMedia("(min-width: 1024px)").matches) {
      setPanelOverride(!expanded);
    } else {
      setMobileOpen((v) => !v);
    }
  };

  return (
    <div
      onClick={(e) => {
        // 只响应遮罩本身的点击（点抽屉内部不关闭）
        if (mobileOpen && e.target === e.currentTarget) setMobileOpen(false);
      }}
      className={`fixed left-0 top-0 z-50 h-dvh w-screen overflow-y-auto transition-[background-color,backdrop-filter] lg:sticky lg:z-auto lg:w-full lg:bg-transparent lg:pointer-events-auto ${
        mobileOpen
          ? "bg-black/30 backdrop-blur-[2px] pointer-events-auto"
          : "bg-transparent pointer-events-none"
      }`}
    >
      <div
        onClickCapture={(e) => {
          // 抽屉内点击链接后自动收起（文件夹切换只改 query，路由 effect 感知不到）
          if (mobileOpen && (e.target as HTMLElement).closest("a")) setMobileOpen(false);
        }}
        className={`relative h-full w-min max-w-full bg-neutral-200 transition-transform duration-300 lg:translate-x-0 ${
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div
          className="h-full w-[var(--sidebar-width)] transition-[width] duration-300"
          style={
            {
              "--sidebar-width": expanded ? "320px" : "80px",
              "--sidebar-groups-width": "80px",
              "--sidebar-areas-width": "240px",
            } as CSSProperties
          }
        >
          <nav className="grid size-full grid-cols-[var(--sidebar-groups-width)_1fr]">
            <AppRail
              name={name}
              onTogglePanel={togglePanel}
              onNavigate={setOptimisticArea}
              activeArea={currentArea}
            />
            <div
              className={`size-full overflow-hidden py-2 pr-2 transition-opacity duration-300 ${
                expanded ? "" : "opacity-0"
              }`}
            >
              <Suspense fallback={null}>
                <NavPanel currentArea={panelArea} counts={counts} learnCourses={learnCourses} />
              </Suspense>
            </div>
          </nav>
        </div>
      </div>
    </div>
  );
}

