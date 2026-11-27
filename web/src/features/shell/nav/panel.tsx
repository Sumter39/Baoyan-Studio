"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { useLastTargetsRoute } from "@/lib/targets/last-route";
import { scrollCurveTime, smoothScrollDuration } from "@/features/shell/nav/anchor-scroll";
import type { AreaKey } from "@/features/shell/nav/sidebar";
import { AREAS, areaConfig, type LearnCourseNav, type PanelItem } from "@/features/shell/nav/areas";
import { AdvisorDrawerFooter } from "@/features/shell/nav/advisor-analysis-footer";
import { cn } from "@/lib/utils";

const anchorSnapshotValues = new Map<symbol, string | null>();

/** 单独包裹 useSearchParams，避免路由切换时让整个面板 Suspense 重挂载、丢失过渡动画 */
function OpenParamWatcher({
  onOpen,
  onScene,
  onTab,
}: {
  onOpen: (v: string) => void;
  onScene: (v: string) => void;
  onTab: (v: string) => void;
}) {
  const sp = useSearchParams();
  const open = sp.get("open") ?? "";
  const scene = sp.get("scene") ?? "";
  const tab = sp.get("tab") ?? "";
  useEffect(() => onOpen(open), [open, onOpen]);
  // URL 不带场景参数时回退到上次所在场景（位置记忆），让栏2高亮与工作台一致
  useEffect(() => onScene(scene || localStorage.getItem("statement-scene") || ""), [scene, onScene]);
  // 课程工作台的页签高亮（缺省 tab 按知识卡处理，与工作台默认值一致）
  useEffect(() => onTab(tab || "card"), [tab, onTab]);
  return null;
}

export function NavPanel({
  currentArea,
  counts,
  learnCourses,
  pathnameOverride,
  recentCoursesHeader,
}: {
  currentArea: AreaKey | null;
  /** 每个文件夹的文档组数 */
  counts: Record<string, number>;
  /** 课程清单（课程学习分区用） */
  learnCourses: LearnCourseNav[];
  /** 预览路由复用真实面板时，仅覆盖高亮与同页导航判断 */
  pathnameOverride?: string;
  /** 课程左栏列表头的排序指示（该组无组名）；未传时组头留空 */
  recentCoursesHeader?: ReactNode;
}) {
  const routePathname = usePathname();
  const pathname = pathnameOverride ?? routePathname;
  const lastTargetsRoute = useLastTargetsRoute(pathname);
  // 档案锚点同时来自 URL、本地位置记忆和滚动事件，按外部 store 订阅；换分区时更换 store 即自然清空。
  const anchorStore = useMemo(() => {
    const key = Symbol("profile-anchor");
    const listeners = new Set<() => void>();
    const emit = () => listeners.forEach((listener) => listener());
    return {
      subscribe(listener: () => void) {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
          anchorSnapshotValues.delete(key);
        };
      },
      getSnapshot() {
        if (currentArea !== "profile" || typeof window === "undefined") return "";
        const value = anchorSnapshotValues.get(key);
        if (value !== undefined && value !== null) return value;
        return window.location.hash.slice(1) || localStorage.getItem("profile-anchor") || "";
      },
      set(next: string) {
        anchorSnapshotValues.set(key, next);
        emit();
      },
      resetFromLocation() {
        anchorSnapshotValues.set(key, null);
        emit();
      },
    };
  }, [currentArea]);
  const anchor = useSyncExternalStore(anchorStore.subscribe, anchorStore.getSnapshot, () => "");
  const [open, setOpen] = useState("");
  const [sceneKey, setSceneKey] = useState("");
  const [tabKey, setTabKey] = useState("card");
  // 点击锚点：点击瞬间预先排定全部档位定时器，时长 = 同量级距离的实测标定值；
  // 切换时刻按滚动缓动曲线的反函数排布（滚动不是匀速的，线性铺开会错位）；
  // 标定复用 spy 已收到的滚动事件（无额外监听/轮询），点过一次同距离后预测即准
  const walkRef = useRef<{
    timers: ReturnType<typeof setTimeout>[];
    until: number;
    /** 本次点击起点（performance.now） */
    start: number;
    /** 最后一次真实滚动事件时刻（标定用） */
    lastScroll: number;
    samples: { d: number; t: number }[];
  }>({ timers: [], until: 0, start: 0, lastScroll: 0, samples: [] });
  // 位置记忆：所在分区落盘（离开档案区清空 state 时因非空判断不写盘）
  useEffect(() => {
    if (anchor) localStorage.setItem("profile-anchor", anchor);
  }, [anchor]);

  useEffect(() => {
    if (currentArea !== "profile") {
      walkRef.current.timers.forEach(clearTimeout);
      walkRef.current = { timers: [], until: 0, start: 0, lastScroll: 0, samples: [] };
      return;
    }
    const syncFromLocation = () => anchorStore.resetFromLocation();
    window.addEventListener("hashchange", syncFromLocation);
    window.addEventListener("popstate", syncFromLocation);
    const handler = (e: Event) => {
      const { id, source } = (e as CustomEvent<{ id: string; source: "click" | "spy" }>).detail;
      if (source === "click") {
        // 新点击取消上一次未走完的行走
        walkRef.current.timers.forEach(clearTimeout);
        walkRef.current.timers = [];

        const ids = Array.from(document.querySelectorAll('a[href^="/profile#"]'))
          .map((a) => a.getAttribute("href")?.split("#")[1] ?? "")
          .filter(Boolean);
        const from = ids.indexOf(anchorStore.getSnapshot());
        const to = ids.indexOf(id);
        if (to < 0) return;
        if (from < 0 || from === to) {
          anchorStore.set(id);
          return;
        }

        // 预先计算本次滚动时长：优先用同量级距离的实测标定，否则用拟合公式
        let distance = 0;
        const container = document.querySelector("[data-scroll-root]");
        const el = document.getElementById(id);
        if (container && el) {
          const margin = parseFloat(getComputedStyle(el).scrollMarginTop || "0") || 0;
          const targetTop = el.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop - margin;
          distance = Math.abs(targetTop - container.scrollTop);
        }
        const near = [...walkRef.current.samples].sort((a, b) => Math.abs(a.d - distance) - Math.abs(b.d - distance))[0];
        const duration =
          near && Math.abs(near.d - distance) <= Math.max(220, distance * 0.3)
            ? near.t
            : smoothScrollDuration(distance);

        // 切换时刻按实测滚动曲线的反函数排布（滚动非匀速：慢起步、中段爆发、长尾收尾）
        const step = to > from ? 1 : -1;
        const n = Math.abs(to - from);
        const start = performance.now();
        walkRef.current.until = start + duration + 250;
        walkRef.current.start = start;
        walkRef.current.lastScroll = start;
        for (let k = 1; k <= n; k++) {
          // 末档按视觉到位（97%）提前切换：长尾爬完最后 3% 路程要占 1/4 时长，肉眼早已停住
          const f = k === n ? 0.97 : k / n;
          const tK = duration * scrollCurveTime(f);
          walkRef.current.timers.push(setTimeout(() => anchorStore.set(ids[from + step * k]), tK));
        }

        // 后台标定：复用 spy 收到的滚动事件回收真实时长，供下一次同量级点击预测
        walkRef.current.timers.push(
          setTimeout(() => {
            const t = Math.round(walkRef.current.lastScroll - start);
            if (t > 150) {
              walkRef.current.samples.push({ d: Math.round(distance), t });
              if (walkRef.current.samples.length > 12) walkRef.current.samples.shift();
            }
          }, duration + 220),
        );
      } else {
        // 行走期间也顺手记录最后一次真实滚动时刻（标定数据源，无额外监听）
        walkRef.current.lastScroll = performance.now();
        if (performance.now() >= walkRef.current.until) anchorStore.set(id);
      }
    };
    window.addEventListener("profile:section", handler);
    return () => {
      window.removeEventListener("hashchange", syncFromLocation);
      window.removeEventListener("popstate", syncFromLocation);
      window.removeEventListener("profile:section", handler);
    };
  }, [currentArea, anchorStore]);

  return (
    <div className="flex h-full w-[calc(var(--sidebar-areas-width)-0.5rem)] flex-col rounded-xl bg-neutral-100">
      <Suspense fallback={null}>
        <OpenParamWatcher onOpen={setOpen} onScene={setSceneKey} onTab={setTabKey} />
      </Suspense>
      {/* 可滚动内容 + 底部渐隐 */}
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <div className="scrollbar-hide max-h-full overflow-y-auto overflow-x-hidden rounded-xl">
          <div className="relative flex flex-col p-3 text-neutral-500">
            <div className="relative w-full overflow-hidden">
              {AREAS.map((area) => {
                const config = areaConfig(area, counts, pathname, lastTargetsRoute, learnCourses);
                return (
                  <Area
                    key={area}
                    visible={area === currentArea}
                    direction={config.direction}
                  >
                    {config.title}
                    <div className="flex flex-col gap-6">
                      {config.groups.map((group, idx) => (
                        <div key={idx} className="flex flex-col gap-0.5">
                          {group.sortIndicator && recentCoursesHeader ? (
                            // 组头位只放排序指示（该组无组名）：左对齐、只读，改排序在课程主页工具栏
                            <div data-course-sort-header className="mb-1.5 flex h-3 items-center pl-2">
                              {recentCoursesHeader}
                            </div>
                          ) : group.name ? (
                            <div className="mb-1.5 pl-2 text-[12px] leading-none text-neutral-400">{group.name}</div>
                          ) : null}
                          {group.items.map((item) => (
                            <NavItem
                              key={item.name}
                              item={item}
                              pathname={pathname}
                              anchor={anchor}
                              openKey={open}
                              sceneKey={sceneKey}
                              tabKey={tabKey}
                            />
                          ))}
                        </div>
                      ))}
                    </div>
                  </Area>
                );
              })}
            </div>
          </div>
        </div>
        <div className="pointer-events-none absolute bottom-0 left-0 z-10 h-16 w-full rounded-b-lg bg-gradient-to-t from-neutral-100 to-transparent"></div>
      </div>
      {currentArea === "advisors" ? (
        <AdvisorDrawerFooter
          unanalyzed={counts.aiUnanalyzed ?? 0}
          pending={counts.aiDrafts ?? 0}
        />
      ) : null}
    </div>
  );
}

function NavItem({
  item,
  pathname,
  anchor,
  openKey,
  sceneKey,
  tabKey,
}: {
  item: PanelItem;
  pathname: string;
  anchor: string;
  openKey: string;
  sceneKey: string;
  tabKey: string;
}) {
  const Icon = item.icon;
  const router = useRouter();
  const [hovered, setHovered] = useState(false);
  // scene/matchOpen 显式给出时按对应查询参数判断高亮，空串表示「没有该参数的默认视图」
  const isActive =
    item.scene !== undefined
      ? sceneKey === item.scene
      : item.tab !== undefined
      ? tabKey === item.tab
      : item.matchOpen !== undefined
      ? openKey === item.matchOpen
      : item.anchor
        ? anchor === item.anchor
        : (item.activeOverride ??
          (item.exact
            ? pathname === item.href
            : pathname.startsWith(item.href.split(/[?#]/)[0])));

  return (
    // prefetch={false}：视口自动预取连隐藏分区里的链接也一起拉（~25 条路由同时排队编译，
    // 点击的 RSC 排在队尾=「点了没反应」）；预热职责由下方悬停 router.prefetch 承担
    <Link
      href={item.href}
      prefetch={false}
      data-active={isActive}
      onPointerEnter={() => {
        setHovered(true);
        // 悬停即预取，把 RSC 往返提前到 hover 阶段
        if (item.scene === undefined || pathname !== "/statement") router.prefetch(item.href);
      }}
      onPointerLeave={() => setHovered(false)}
      onClick={(e) => {
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        // 场景只换客户端上下文；整页导航会和自动载入会话的 URL 回写赛跑。
        if (item.scene !== undefined && pathname === "/statement") {
          e.preventDefault();
          if (window.location.search !== item.href.slice(item.href.indexOf("?"))) {
            window.history.pushState(null, "", item.href);
          }
          return;
        }
        // 已在目标页时，锚点改为平滑滚动（主内容在嵌套滚动容器内）
        const hash = item.href.split("#")[1];
        if (hash && pathname.startsWith(item.href.split("#")[0])) {
          e.preventDefault();
          // source=click：蓝标由「实测滚动进度」驱动逐档行走（不估算时长），停稳钉在目标
          window.dispatchEvent(new CustomEvent("profile:section", { detail: { id: hash, source: "click" } }));
          document.getElementById(hash)?.scrollIntoView({
            behavior: "smooth",
            block: "start",
          });
          return;
        }
        // 同页查询参数导航：Next 默认会把滚动重置到顶部，导致后续 scrollIntoView 从顶部滚起；
        // 改用 scroll:false 导航，保留当前位置（导师抽屉点学校 → 平滑滚到该学校卡片）
        if (item.preserveScroll && pathname === item.href.split(/[?#]/)[0]) {
          e.preventDefault();
          router.push(item.href, { scroll: false });
        }
      }}
      className={cn(
        "text-content-default group flex h-8 items-center justify-between rounded-lg p-2 text-sm leading-none transition-[background-color,color,font-weight] duration-75",
        "outline-none focus-visible:ring-2 focus-visible:ring-black/50",
        isActive
          ? "bg-blue-100/50 font-medium text-blue-600 hover:bg-blue-100/80 active:bg-blue-100"
          : "hover:bg-bg-inverted/5 active:bg-bg-inverted/10",
      )}
    >
      <span className="flex min-w-0 flex-1 items-center gap-2.5">
        <Icon
          className="size-4 shrink-0 group-data-[active=true]:text-blue-600"
          data-hovered={hovered}
        />
        <span className="truncate">{item.name}</span>
      </span>
      {item.count !== undefined || item.badge ? (
        <span className="ml-2 flex shrink-0 items-center gap-2">
          {item.count !== undefined ? (
            <span
              className={cn(
                "text-[11px] tabular-nums",
                isActive ? "text-blue-500/70" : "text-neutral-400",
              )}
            >
              {item.count}
            </span>
          ) : null}
          {item.badge ? (
            <span
              className={cn(
                "flex items-center justify-center rounded px-1.5 py-0.5 text-xs font-semibold",
                isActive ? "bg-blue-600 text-white" : "bg-blue-100 text-blue-600",
              )}
            >
              {item.badge}
            </span>
          ) : null}
        </span>
      ) : null}
    </Link>
  );
}

function Area({
  visible,
  direction,
  children,
}: {
  visible: boolean;
  direction: "left" | "right";
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        // Tailwind v4 的 translate-x 工具类作用在独立 CSS translate 属性上（不是 transform），
        // 过渡列表必须显式包含 translate，否则切换分区时位移瞬跳、只剩淡入淡出
        "left-0 top-0 flex flex-col md:transition-[opacity,translate] md:duration-300",
        visible
          ? "relative w-full opacity-100"
          : cn(
              "pointer-events-none absolute inset-0 overflow-hidden opacity-0",
              direction === "left" ? "-translate-x-full" : "translate-x-full",
            ),
      )}
      aria-hidden={!visible ? "true" : undefined}
      inert={!visible}
    >
      {children}
    </div>
  );
}
