"use client";

import { Suspense, useEffect, useState, useSyncExternalStore } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { ChartColumn, Coins, FileText, Mail, MessagesSquare, PenLine, ScrollText, Settings, Waypoints } from "lucide-react";
import { FOLDERS, FOLDER_ICONS } from "@/lib/folders";
import { anim, CHANNEL_ANIMATED, ROUTE_ICONS, type IconComponent } from "@/components/route-icons";
import { barsRise, bubblePop, coinsBounce, fileLines, gearTurn, IconMsgs, mailFly, scrollDraw, waypointsPulse } from "@/components/icons";
import { isWideRoute } from "@/components/content-shell";
import { getPageTitle, subscribePageTitle } from "@/lib/page-title";
import { IconSidebar } from "@/components/icons";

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

/** 院校下的子页有自己的标题和图标（批次页），与侧栏抽屉共用动效 */
const TARGET_SUBS: Record<string, { name: string; icon: IconComponent }> = {
  "/targets/camp": { name: "夏令营", icon: CHANNEL_ANIMATED["夏令营"] },
  "/targets/pre": { name: "预推免", icon: CHANNEL_ANIMATED["预推免"] },
  "/targets/jiu": { name: "九推", icon: CHANNEL_ANIMATED["九推"] },
  "/targets/other": { name: "其它", icon: CHANNEL_ANIMATED["其它"] },
};

/** AI 文书顶栏跟随栏2场景（与院校批次页同理） */
const STATEMENT_SUBS: Record<string, { name: string; icon: IconComponent }> = {
  taocixin: { name: "套磁信", icon: anim(Mail, mailFly) },
  reply: { name: "回复邮件", icon: IconMsgs },
  ps: { name: "个人陈述", icon: anim(FileText, fileLines) },
  interview: { name: "面试介绍", icon: anim(MessagesSquare, bubblePop) },
  recommend: { name: "推荐信", icon: anim(PenLine, fileLines) },
};

/** AI 中心已拆为独立页面，顶栏显示子页名而非分区名（与院校批次页同理） */
const AI_SUBS: Record<string, { name: string; icon: IconComponent }> = {
  "/ai/model": { name: "模型管理", icon: anim(Settings, gearTurn) },
  "/ai/assign": { name: "模型指派", icon: anim(Waypoints, waypointsPulse) },
  "/ai/prompts": { name: "提示词", icon: anim(ScrollText, scrollDraw) },
  "/ai/stats": { name: "统计信息", icon: anim(ChartColumn, barsRise) },
  "/ai/usage": { name: "消耗明细", icon: anim(Coins, coinsBounce) },
};

/** 材料库下显示文件夹图标 + 名称（每个文件夹是独立板块） */
function Title({ fallback, fixedIcon }: { fallback: string; fixedIcon?: IconComponent }) {
  const open = useSearchParams().get("open");
  const folder = open ? FOLDERS.find((f) => f.key === open) : null;
  const Icon = fixedIcon ?? (folder ? anim(FOLDER_ICONS[folder.key]) : null);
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

/** 单独包裹 useSearchParams，避免整页降级（与 nav-panel 的 OpenParamWatcher 同模式） */
function SceneParamWatcher({ onScene }: { onScene: (v: string) => void }) {
  const scene = useSearchParams().get("scene") ?? "";
  useEffect(() => onScene(scene), [scene, onScene]);
  return null;
}

export function SiteHeader() {
  const pathname = usePathname();
  // 档案页栏2已有「我的档案」大标题，AI 文书的场景名挪进左栏顶部（DeepSeek 式）——
  // 页头隐藏但不卸载：instant 导航的 ViewTransition 边界下条件返回 null 会触发 React 19.2 的静态标记内部报错
  const hidden = pathname.startsWith("/profile") || pathname.startsWith("/statement");
  // AI 文书顶栏跟随栏2场景（?scene=，与栏2选中态同源）
  const [sceneParam, setSceneParam] = useState("");
  // 详情页的标题读数据（学校批次），由页面挂载时写入；SSR 阶段恒为 null
  const override = useSyncExternalStore(subscribePageTitle, getPageTitle, () => null);
  const isDetail = /^\/targets\/\d+$/.test(pathname);

  const base = Object.keys(TITLES)
    .filter((k) => pathname === k || (k !== "/" && pathname.startsWith(`${k}/`)))
    .sort((a, b) => b.length - a.length)[0];
  const subKey = Object.keys(TARGET_SUBS)
    .filter((k) => pathname === k || pathname.startsWith(`${k}/`))
    .sort((a, b) => b.length - a.length)[0];
  const aiSubKey = Object.keys(AI_SUBS).find((k) => pathname === k);
  const sub = subKey ? TARGET_SUBS[subKey] : aiSubKey ? AI_SUBS[aiSubKey] : null;

  // 无 ?scene= 时按编辑器默认场景（套磁信）显示，顶栏始终反映当前场景
  const statementSub = pathname.startsWith("/statement") ? (STATEMENT_SUBS[sceneParam || "taocixin"] ?? null) : null;
  const shown = (isDetail && override ? override : sub) ?? statementSub;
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
            </div>
          </div>
      </div>
    </header>
  );
}
