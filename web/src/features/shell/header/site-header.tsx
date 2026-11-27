"use client";

import { Suspense, useEffect, useState, useSyncExternalStore } from "react";
import { Lock } from "lucide-react";
import { usePathname, useSearchParams } from "next/navigation";
import { FOLDERS, FOLDER_ICONS } from "@/lib/files/folders";
import { anim, ROUTE_ICONS, type IconComponent } from "@/features/shell/nav/icons";
import { isWideRoute } from "@/features/shell/content-shell";
import { getPageTitle, subscribePageTitle } from "@/lib/page-title";
import { IconSidebar } from "@/components/icons";
import { useLastTargetsRoute } from "@/lib/targets/last-route";
import { activeNavItem } from "@/features/shell/nav/areas";

const TITLES: Record<string, string> = {
  "/profile": "档案",
  "/experience": "经历库",
  "/awards": "奖励库",
  "/materials": "材料库",
  "/targets": "院校总览",
  "/advisors": "全部导师",
  "/statement": "AI 文书",
  "/learn": "课程学习",
  "/ai": "AI 中心",
};

/** 文件夹图标在模块级预生成，避免每次渲染新建组件 */
const FOLDER_ANIMATED: Record<string, IconComponent> = Object.fromEntries(
  FOLDERS.map((f) => [f.key, anim(FOLDER_ICONS[f.key])]),
);

/** 材料库下显示文件夹图标 + 名称（每个文件夹是独立板块） */
function Title({ fallback, fixedIcon }: { fallback: string; fixedIcon?: IconComponent }) {
  const open = useSearchParams().get("open");
  const folder = open ? FOLDERS.find((f) => f.key === open) : null;
  const Icon = fixedIcon ?? (folder ? FOLDER_ANIMATED[folder.key] : null);
  const [hovered, setHovered] = useState(false);
  return (
    <h1
      className="flex min-w-0 items-center gap-2 text-[15px] font-semibold leading-none text-content-emphasis"
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
    >
      {Icon ? (
        <Icon className="size-4 shrink-0 text-neutral-700" data-hovered={hovered} />
      ) : null}
      {folder?.name ?? fallback}
    </h1>
  );
}

/** 单独包裹 useSearchParams，避免整页降级（与 nav/panel 的 OpenParamWatcher 同模式） */
function SceneParamWatcher({ onScene }: { onScene: (v: string) => void }) {
  const scene = useSearchParams().get("scene") ?? "";
  useEffect(() => onScene(scene), [scene, onScene]);
  return null;
}

export function SiteHeader() {
  const pathname = usePathname();
  // 档案页栏2已有「我的档案」大标题，AI 文书的场景名挪进左栏顶部（DeepSeek 式）——
  // 页头隐藏但不卸载：instant 导航的 ViewTransition 边界下条件返回 null 会触发 React 19.2 的静态标记内部报错
  const hidden =
    pathname === '/learn' ||
    pathname.startsWith('/profile') ||
    pathname.startsWith('/statement') ||
    // /learn 主页与子路径同 AI 文书：主页有自带 64px 页头（生产迁移），页头隐藏不卸载
    /^\/learn\/.+$/.test(pathname);
  // AI 文书顶栏跟随栏2场景（?scene=，与栏2选中态同源）
  const [sceneParam, setSceneParam] = useState("");
  // 详情页的标题读数据（学校批次），由页面挂载时写入；SSR 阶段恒为 null
  const override = useSyncExternalStore(subscribePageTitle, getPageTitle, () => null);
  const isDetail = /^\/targets\/\d+$/.test(pathname);
  const lastRoute = useLastTargetsRoute(pathname);

  const base = Object.keys(TITLES)
    .filter((k) => pathname === k || (k !== "/" && pathname.startsWith(`${k}/`)))
    .sort((a, b) => b.length - a.length)[0];

  // 子页标题从栏 2 配置解析（activeNavItem，单一事实源）——新增子页不用再登记顶栏。
  // 只覆盖「页头显示子页名」的分区：院校批次页、AI 中心、AI 文书（页头隐藏但保持同源）；
  // 其余分区页头就是分区名（TITLES），材料库文件夹名由 Title 组件按 ?open= 单独取
  const derived =
    base === "/targets" && !isDetail
      ? activeNavItem("targets", pathname, { lastRoute })
      : base === "/ai"
        ? activeNavItem("ai", pathname, {})
        : base === "/statement"
          ? activeNavItem("writer", pathname, { scene: sceneParam || "taocixin" })
          : base === "/learn" && pathname !== "/learn"
            ? activeNavItem("courses", pathname, { scene: sceneParam })
            : null;
  const shown = isDetail && override ? override : derived;
  const title = shown ? shown.name : base ? TITLES[base] : "档案";
  const icon = shown ? shown.icon : base ? ROUTE_ICONS[base] : undefined;

  return (
    <header
      aria-hidden={hidden}
      className={`mb-2 rounded-xl border border-border-subtle bg-white px-4 py-2 ${hidden ? "hidden" : ""}`}
    >
      <Suspense fallback={null}>
        <SceneParamWatcher onScene={setSceneParam} />
      </Suspense>
      <div
        className={`@container/page mx-auto flex w-full items-center justify-between gap-4 px-3 lg:px-6 h-11 ${
          isWideRoute(pathname) ? "max-w-[1600px]" : "max-w-screen-xl"
        }`}
      >
          <div className="flex min-w-0 items-center gap-4">
            <button
              type="button"
              aria-label="打开导航"
              onClick={() => window.dispatchEvent(new CustomEvent("sidebar:toggle"))}
              className="group flex h-auto w-fit items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-transparent p-1 text-sm text-content-default transition-all hover:bg-neutral-900/5 lg:hidden"
            >
              <IconSidebar className="size-4" />
            </button>
            <div className="flex min-w-0 items-center gap-2">
              <Suspense fallback={<h1 className="min-w-0 text-[15px] font-semibold leading-none text-content-emphasis">{title}</h1>}>
                <Title fallback={title} fixedIcon={icon} />
              </Suspense>
              {pathname === "/ai/prompts" ? (
                <span className="flex items-center gap-1 rounded-full bg-neutral-100 px-2 py-1 text-[11px] font-medium leading-none text-neutral-600">
                  <Lock size={11} strokeWidth={2.2} />
                  只读
                </span>
              ) : null}
            </div>
          </div>
      </div>
    </header>
  );
}
