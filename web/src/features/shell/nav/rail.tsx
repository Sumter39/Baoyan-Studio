"use client";

import { Tip } from "@/components/ui/tooltip";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { IconBookFlip, IconMsgs, IconSpark, IconStore, IconUser, IconWallet } from "@/components/icons";
import { useState, type ReactNode } from "react";
import { useLastTargetsRoute } from "@/lib/targets/last-route";
import type { AreaKey } from "@/features/shell/nav/sidebar";
import { ROUTE_ICONS } from "@/features/shell/nav/icons";

const ITEMS: {
  area: AreaKey;
  href: string;
  label: string;
  Icon: (p: { className?: string; "data-hovered"?: boolean }) => ReactNode;
}[] = [
  { area: "profile", href: "/profile", label: "档案", Icon: IconUser },
  { area: "materials", href: "/materials", label: "材料库", Icon: IconWallet },
  { area: "targets", href: "/targets", label: "院校", Icon: IconStore },
  { area: "advisors", href: "/advisors", label: "导师", Icon: ROUTE_ICONS["/advisors"] },
  { area: "writer", href: "/statement", label: "AI 文书", Icon: IconMsgs },
  { area: "courses", href: "/learn", label: "课程学习", Icon: IconBookFlip },
];

export function AppRail({
  name,
  onTogglePanel,
  onNavigate,
  activeArea,
  coursesHref = "/learn",
}: {
  name: string;
  onTogglePanel?: () => void;
  /** 点击分区图标时立刻回调（乐观高亮/抽屉切换，不等路由提交） */
  onNavigate?: (area: AreaKey) => void;
  /** 当前生效分区（含乐观值），高亮用它而不是从 pathname 现算 */
  activeArea?: AreaKey | null;
  /** 课程学习 rail 入口恢复上次停留页；栏 2 的课程主页仍直达 /learn */
  coursesHref?: string;
}) {
  const router = useRouter();
  const [hovered, setHovered] = useState<string | null>(null);
  // 院校位置记忆：rail 点回来落上次停留的批次列表页（targets:last-route，与详情页返回/高亮同源），
  // 没来过落总览。用响应式 store 而非挂载读一次——rail 不随分区导航重挂，读一次会拿到陈旧值
  const pathname = usePathname();
  const lastTargetsRoute = useLastTargetsRoute(pathname);
  const targetsHref = lastTargetsRoute ?? "/targets";

  return (
    <aside className="flex flex-col items-center justify-between">
      <div className="flex flex-col items-center p-2">
        <div className="pb-2 pt-3">
          <Tip label="侧栏" side="right" sideOffset={8}>
            <button
              type="button"
              onClick={onTogglePanel}
              className="block cursor-pointer overflow-visible rounded-lg px-2 py-4 outline-none transition-opacity hover:opacity-80 focus-visible:ring-2 focus-visible:ring-black/50"
            >
              <span
                className="flex flex-col items-center"
                style={{ fontFamily: '"KaiTi", "楷体", "STKaiti", "STZhongsong", serif' }}
              >
                {(["保", "研"] as const).map((ch) => (
                  <span
                    key={ch}
                    className="block"
                    style={{
                      fontSize: 30,
                      lineHeight: "38px",
                      fontWeight: 700,
                      backgroundImage: "linear-gradient(180deg, #171717 15%, #71717a 100%)",
                      WebkitBackgroundClip: "text",
                      backgroundClip: "text",
                      color: "transparent",
                      filter: "drop-shadow(0 1px 1px rgba(0, 0, 0, 0.14))",
                    }}
                  >
                    {ch}
                  </span>
                ))}
              </span>
            </button>
          </Tip>
        </div>

        <div className="flex flex-col gap-2">
          {ITEMS.map(({ area, href: baseHref, label, Icon }) => {
            const href = area === "targets" ? targetsHref : area === "courses" ? coursesHref : baseHref;
            return (
              <Link
                key={baseHref}
                href={href}
                aria-label={label}
                // prefetch={false}：视口自动预取与悬停预取职责重复（见 panel.tsx），关掉避免无谓 RSC 往返
                prefetch={false}
                onPointerEnter={() => {
                  setHovered(href);
                  // 悬停即预取目标分区，把 RSC 往返提前到 hover 阶段
                  router.prefetch(href);
                }}
                onPointerLeave={() => setHovered(null)}
                onClick={() => onNavigate?.(area)}
                className={`relative flex w-14 flex-col items-center gap-1.5 rounded-lg border bg-transparent py-2.5 outline-none transition-[background-color,border-color,box-shadow] duration-150 focus-visible:ring-2 focus-visible:ring-black/50 ${
                  activeArea === area
                    ? "border-black/[0.06] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)]"
                    : "border-transparent hover:bg-neutral-100 active:bg-neutral-100"
                }`}
              >
                <Icon className="size-6 text-content-default" data-hovered={hovered === href} />
                <span className="text-[10px] font-medium leading-none text-neutral-500">{label}</span>
              </Link>
            );
          })}
        </div>
      </div>

      <div className="flex flex-col items-center gap-2 py-3">
        <Link
          href="/ai"
          aria-label="AI 中心"
          prefetch={false}
          onPointerEnter={() => {
            setHovered("/ai");
            router.prefetch("/ai");
          }}
          onPointerLeave={() => setHovered(null)}
          onClick={() => onNavigate?.("ai")}
          className={`flex w-14 flex-col items-center gap-1.5 rounded-lg border bg-transparent py-2.5 outline-none transition-[background-color,border-color,box-shadow] duration-150 focus-visible:ring-2 focus-visible:ring-black/50 ${
            activeArea === "ai"
              ? "border-black/[0.06] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)]"
              : "border-transparent hover:bg-neutral-100 active:bg-neutral-100"
          }`}
        >
          <IconSpark className="size-6 text-content-default" data-hovered={hovered === "/ai"} />
          <span className="text-[10px] font-medium leading-none text-neutral-500">AI 中心</span>
        </Link>
        <div className="flex w-14 items-center justify-center py-1">
          <Tip label={name}>
            <div className="flex size-11 cursor-default items-center justify-center">
              <span className="flex size-7 items-center justify-center rounded-full bg-black text-[10px] font-semibold text-white">
                {name.slice(-2)}
              </span>
            </div>
          </Tip>
        </div>
      </div>
    </aside>
  );
}
