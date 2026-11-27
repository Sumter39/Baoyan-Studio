"use client";

import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Download, FileText, FolderOpen, NotebookPen, Presentation, X } from "lucide-react";
import { chapterAnchorPrefix } from "@/features/courses/md";
import { cn } from "@/lib/utils";
import { type FigureMap, MarkdownView } from "@/features/courses/md-view";
import { type CourseTab, type WorkbenchChapter, type WorkbenchFile } from "@/features/courses/workbench/tabs";
import { previewKind } from "@/lib/files/preview-kind";
import { useScrollMemory } from "@/hooks/use-scroll-memory";
import { PdfView } from "@/components/preview/pdf-view";
import { PptxView } from "@/components/preview/pptx-view";
import { PptView } from "@/components/preview/ppt-view";

function tabIcon(t: CourseTab) {
  if (t.kind === "doc") return <FileText className="h-4 w-4" />;
  if (t.kind === "quiz") return <NotebookPen className="h-4 w-4" />;
  if (t.kind === "manage") return <FolderOpen className="h-4 w-4" />;
  return previewKind(t.ext ?? "") === "ppt" || previewKind(t.ext ?? "") === "pptx" ? (
    <Presentation className="h-4 w-4" />
  ) : (
    <FileText className="h-4 w-4" />
  );
}

/** 标签条：几何按 Chromium TabStyle（条高 41 / 标签高 35 / 顶角 10）；悬停底与分隔条以文字轴心（条带内 23.5，与线上字体墨迹中心实测重合）对齐，分隔条邻接激活/悬停时淡出，颜色用项目中性色 */
export function TabStrip({
  tabs,
  activeId,
  onSelect,
  onClose,
  onCloseLeft,
  onCloseRight,
  onCloseOthers,
  onCloseAll,
  dirtyDoc = false,
  memoryKey,
}: {
  tabs: CourseTab[];
  activeId: string;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  onCloseLeft: (id: string) => void;
  onCloseRight: (id: string) => void;
  onCloseOthers: (id: string) => void;
  onCloseAll: () => void;
  /** 正文有未保存修改：关闭键左侧显示圆点 */
  dirtyDoc?: boolean;
  /** 标签栏横向滚动位置 */
  memoryKey?: string;
}) {
  const tabScrollRef = useScrollMemory(memoryKey ?? null, true, tabs.length > 0, "left");
  const [menu, setMenu] = useState<{ x: number; y: number; id: string } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [placed, setPlaced] = useState<{ top: number; left: number } | null>(null);
  /** 悬停的标签：分隔条要对相邻标签的悬停淡出（Chromium 的 hover 插值规则） */
  const [hoverTab, setHoverTab] = useState<string | null>(null);

  // 右键菜单锚在光标处，越界时收进视口
  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!menu || !el) {
      setPlaced(null);
      return;
    }
    setPlaced({
      left: Math.max(8, Math.min(menu.x, window.innerWidth - el.offsetWidth - 8)),
      top: Math.max(8, Math.min(menu.y, window.innerHeight - el.offsetHeight - 8)),
    });
  }, [menu]);

  // 点外/Esc/滚动/缩放收起；滚动即收与原生菜单的习惯一致
  useEffect(() => {
    if (!menu) return;
    const onDoc = (e: MouseEvent) => {
      if (menuRef.current?.contains(e.target as Node)) return;
      setMenu(null);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenu(null);
    const onGone = () => setMenu(null);
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onGone, true);
    window.addEventListener("resize", onGone);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onGone, true);
      window.removeEventListener("resize", onGone);
    };
  }, [menu]);

  const menuIdx = menu ? tabs.findIndex((t) => t.id === menu.id) : -1;
  const menuItem =
    "relative flex min-h-7 w-full cursor-pointer items-center rounded-md px-2 py-1 text-left text-[13px] text-neutral-700 transition-colors hover:bg-neutral-100 disabled:pointer-events-none disabled:text-neutral-300 disabled:opacity-100";

  return (
    <div className="flex h-[41px] shrink-0 items-stretch bg-[#ededed] pr-1.5">
      <div ref={tabScrollRef} className="flex min-w-0 flex-1 items-end gap-0 overflow-x-auto pl-3 pt-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {tabs.map((t, i) => {
          const on = t.id === activeId;
          const isDirty = t.kind === "doc" && dirtyDoc;
          return (
            <Fragment key={t.id}>
              {/* 分隔条：2×13 与文字墨迹同高（实测 12.5~13），中心对齐文字轴心（rail 顶 6 + 上 11 → 条带内中心 23.5，与实测墨迹中心一致）；水平常驻居中（mx-px）；
                  邻接激活页或相邻标签悬停时淡出让位 */}
              {i > 0 ? (
                <span
                  aria-hidden
                  className={cn(
                    "pointer-events-none mx-px h-[13px] w-0.5 shrink-0 self-start mt-[11px] rounded-full bg-neutral-400/70 transition-opacity duration-150",
                    (on || tabs[i - 1].id === activeId || hoverTab === t.id || hoverTab === tabs[i - 1].id) && "opacity-0",
                  )}
                />
              ) : null}
              <div
                role="tab"
                aria-selected={on}
                onClick={() => onSelect(t.id)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setMenu({ x: e.clientX, y: e.clientY, id: t.id });
                }}
                onAuxClick={(e) => {
                  if (e.button === 1) {
                    e.preventDefault();
                    onClose(t.id);
                  }
                }}
                onMouseEnter={() => setHoverTab(t.id)}
                onMouseLeave={() => setHoverTab((cur) => (cur === t.id ? null : cur))}
                className={cn(
                  "group relative flex h-[35px] min-w-[88px] max-w-[240px] flex-[0_1_240px] cursor-pointer items-center rounded-t-[10px] px-3 text-[13px] transition-[background-color,color] duration-150",
                  on ? "bg-white text-[#171717]" : "text-[#737373] hover:text-[#404040]",
                  on
                    ? // 激活：白底与内容区衔接，外扩圆角衔接件
                      "before:pointer-events-none before:absolute before:bottom-0 before:-left-3 before:size-3 before:bg-[radial-gradient(circle_at_0_0,transparent_12px,#fff_12px)] before:opacity-100 after:pointer-events-none after:absolute after:bottom-0 after:-right-3 after:size-3 after:bg-[radial-gradient(circle_at_100%_0,transparent_12px,#fff_12px)] after:opacity-100"
                    : // 悬停底：detached 圆角矩形，高 28、左右内缩 3、标签内上下各 3.5——中心对齐文字轴心（线上字体墨迹中心实测与其重合），不贴槽底
                      "before:pointer-events-none before:absolute before:inset-x-[3px] before:top-[3.5px] before:bottom-[3.5px] before:rounded-[10px] before:bg-white/40 before:opacity-0 before:transition-opacity before:duration-150 hover:before:opacity-100",
                )}
              >
                <span className={cn("relative mr-2 shrink-0", on ? "text-[#525252]" : "text-[#a3a3a3] group-hover:text-[#525252]")}>{tabIcon(t)}</span>
                <span className="relative min-w-0 flex-1 overflow-hidden whitespace-nowrap text-left [mask-image:linear-gradient(to_right,#000_calc(100%-16px),transparent)]">
                  {t.title}
                </span>
                <button
                  type="button"
                  aria-label="关闭标签"
                  onClick={(e) => {
                    e.stopPropagation();
                    onClose(t.id);
                  }}
                  className={cn(
                    "relative ml-1 flex h-5 shrink-0 items-center gap-1 rounded-full transition-colors duration-150 hover:bg-black/[0.05]",
                    isDirty ? "px-1" : "w-5 justify-center",
                    // 关闭键常驻：当前标签深一档，其余标签浅一档，悬停再加深
                    on ? "text-[#737373] hover:text-[#404040]" : "text-[#bfbfbf] hover:text-[#8a8a8a]",
                  )}
                >
                  {isDirty ? <span aria-hidden className="size-1.5 rounded-full bg-neutral-400" /> : null}
                  <X className="h-3 w-3" />
                </button>
              </div>
            </Fragment>
          );
        })}
        {tabs.length ? (
          <span
            aria-hidden
            className={cn(
              "pointer-events-none mx-px mt-[11px] h-[13px] w-0.5 shrink-0 self-start rounded-full bg-neutral-400/70 transition-opacity duration-150",
              // 末尾这根与标签间分隔条同一套规则：邻接激活页消失、相邻悬停淡出（点击状态下两边不出现竖条为准）
              (tabs[tabs.length - 1].id === activeId || hoverTab === tabs[tabs.length - 1].id) && "opacity-0",
            )}
          />
        ) : null}
      </div>
      {menu
        ? createPortal(
            <div
              ref={menuRef}
              onContextMenu={(e) => e.preventDefault()}
              className="fixed z-[80] flex min-w-40 flex-col gap-0.5 rounded-lg border border-border-subtle bg-white p-1 shadow-[0_8px_24px_#00000014]"
              style={{
                top: placed?.top ?? 0,
                left: placed?.left ?? 0,
                visibility: placed ? "visible" : "hidden",
              }}
            >
              <button
                type="button"
                disabled={menuIdx <= 0}
                className={menuItem}
                onClick={() => {
                  onCloseLeft(menu.id);
                  setMenu(null);
                }}
              >
                关闭左侧标签
              </button>
              <button
                type="button"
                disabled={menuIdx >= tabs.length - 1}
                className={menuItem}
                onClick={() => {
                  onCloseRight(menu.id);
                  setMenu(null);
                }}
              >
                关闭右侧标签
              </button>
              <button
                type="button"
                disabled={tabs.length < 2}
                className={menuItem}
                onClick={() => {
                  onCloseOthers(menu.id);
                  setMenu(null);
                }}
              >
                关闭其他标签
              </button>
              <div className="-mx-1 my-1 h-px bg-neutral-100" />
              <button
                type="button"
                className={menuItem}
                onClick={() => {
                  onCloseAll();
                  setMenu(null);
                }}
              >
                关闭所有标签
              </button>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

/** 正文定位目标：锚点 + 从小节顶部起算的比例；模式间交接用 instant 直接落位，不做滚动动画 */
export type DocScrollTarget = {
  anchor: string;
  nonce: number;
  /** 下一锚点：按比例在两锚点之间插值，用来还原小节内部的阅读位置 */
  nextAnchor?: string | null;
  fraction?: number;
  instant?: boolean;
  /** 上次在文末：懒挂载补高后继续贴底 */
  bottom?: boolean;
};

/** 章内容渲染高度估算（px）：行宽 860px 约每 1400 字符一屏，低估为主（下方撑高不影响当前视图，收缩才会跳滚动条） */
function chapterEstimate(content: string) {
  return Math.max(160, Math.min(2600, Math.round((content.length / 1400) * 800)));
}

/** 章内分块：按 ### 小节切块（围栏感知），offset = 本块之前章内 ###–###### 标题数（锚点号续接章内全局序号），count = 本块含标题数 */
function splitChapterBlocks(content: string): { text: string; offset: number; count: number }[] {
  const lines = content.split("\n");
  const blocks: { text: string; offset: number; count: number }[] = [];
  let inFence = false;
  let offset = 0;
  let bufOffset = 0;
  let buf: string[] = [];
  const flush = () => {
    if (buf.length) blocks.push({ text: buf.join("\n"), offset: bufOffset, count: offset - bufOffset });
    buf = [];
  };
  for (const line of lines) {
    if (/^\s*```/.test(line)) inFence = !inFence;
    if (!inFence && /^###\s+/.test(line)) {
      flush();
      bufOffset = offset;
    }
    if (!inFence && /^#{3,6}\s+/.test(line)) offset += 1;
    buf.push(line);
  }
  flush();
  return blocks;
}

/** 章懒挂载：长文档只先渲染首屏章节，其余占位，滚动接近再挂载（挂过保留，memo 命中不再重解析） */
function LazyChapter({
  estimate,
  force,
  onMount,
  children,
}: {
  estimate: number;
  force: boolean;
  onMount: () => void;
  children: ReactNode;
}) {
  const [selfMounted, setSelfMounted] = useState(false);
  const holderRef = useRef<HTMLElement>(null);
  // force（跳转目标章）在 render 期直接生效；IO 挂载走 selfMounted
  const mounted = selfMounted || force;

  useEffect(() => {
    if (mounted) return;
    const el = holderRef.current;
    const root = el?.closest<HTMLElement>("[data-doc-scroll]");
    if (!el || !root) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          io.disconnect();
          setSelfMounted(true);
          onMount();
        }
      },
      // 提前约两屏挂载，连续滚动不露占位
      { root, rootMargin: "1000px 0px 1200px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [mounted, onMount]);

  if (mounted) return children;
  return <section ref={holderRef} data-lazy style={{ minHeight: estimate }} />;
}

/** 块懒挂载：章内 ### 小节逐块挂载，长章的首屏渲染长任务被切小（挂过保留，memo 命中不再重解析） */
function LazyBlock({
  estimate,
  force,
  onMount,
  children,
}: {
  estimate: number;
  force: boolean;
  onMount: () => void;
  children: ReactNode;
}) {
  const [selfMounted, setSelfMounted] = useState(false);
  const holderRef = useRef<HTMLDivElement>(null);
  const mounted = selfMounted || force;

  useEffect(() => {
    if (mounted) return;
    const el = holderRef.current;
    const root = el?.closest<HTMLElement>("[data-doc-scroll]");
    if (!el || !root) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          io.disconnect();
          setSelfMounted(true);
          onMount();
        }
      },
      { root, rootMargin: "600px 0px 900px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [mounted, onMount]);

  if (mounted) return children;
  return <div ref={holderRef} data-lazy style={{ minHeight: estimate }} />;
}

/** 整份课程正文：一个标签、连续滚动；scrollTarget 只负责在文档内定位 */

export function DocView({
  courseName,
  intro,
  chapters,
  figureMap,
  scrollTarget,
  active,
  onVisibleChapter,
}: {
  courseName: string;
  /** 课程导语：第一个 ## 之前的原文 */
  intro: string;
  chapters: WorkbenchChapter[];
  figureMap: FigureMap;
  scrollTarget: DocScrollTarget | null;
  active: boolean;
  /** fraction：当前锚点到下一锚点之间的阅读进度（0–1） */
  onVisibleChapter: (chapterId: number, headingAnchor: string | null, fraction: number, atBottom: boolean) => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  /** 已挂载章的版本号：懒挂载的新章进入 DOM 后重试定位与高亮探查 */
  const [mountVersion, setMountVersion] = useState(0);
  const bumpMounted = useCallback(() => setMountVersion((v) => v + 1), []);
  /** scrollTarget 指向的章：即使还在屏外也立即挂载，否则定位锚点永远找不到 */
  const forcedId = scrollTarget ? Number(/^chapter-(\d+)/.exec(scrollTarget.anchor)?.[1]) : NaN;
  /** 已对齐过的 scrollTarget nonce：章挂载重启对齐循环时不重复直达 */
  const smoothDoneRef = useRef<number>(0);
  const isForced = useCallback((id: number) => chapters.some((c) => c.id === id) && id === forcedId, [chapters, forcedId]);
  /** 跳转目标的小节序号：目标章已挂但目标块没挂时，定位锚点同样找不到 */
  const forcedHeading = scrollTarget ? Number(/-h(\d+)$/.exec(scrollTarget.anchor)?.[1]) : NaN;
  const isForcedBlock = useCallback(
    (chapterId: number, block: { offset: number; count: number }) =>
      forcedId === chapterId && Number.isFinite(forcedHeading) && forcedHeading >= block.offset && forcedHeading < block.offset + block.count,
    [forcedId, forcedHeading],
  );

  // 挂载归零：Chrome 刷新会把滚动容器恢复到上次卸载时的位置（浏览器级残留，先于 React），
  // 显式归零——刷新 / 换课后正文一律从顶部呈现，避免「上次的位置 → 现在的位置」两次跳变；
  // scrollTarget 的跳转 effect 在本组件内后声明，会覆盖这里的归零
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (root) root.scrollTop = 0;
  }, []);
  /** 点击索引后的平滑滚动期间不让滚动探查抢走高亮/对话上下文 */
  const spyLockRef = useRef(0);
  /** 最近一次滚动事件时的贴底状态：直播写入在视口下方撑高文档不触发 scroll 事件，
   *  探查重跑（chapters 引用变化）时用记忆值，避免「夹紧在末章 + 内容增长」被误判回上一章 */
  const atBottomRef = useRef(false);
  const measureRef = useRef<() => void>(() => {});

  // 模式切换的落位：layout 阶段直接写 scrollTop，避免先露出文档顶部再滚过去；目标章懒挂载完成后（mountVersion 变化）在这里重试
  useLayoutEffect(() => {
    const target = scrollTarget;
    const root = rootRef.current;
    if (!target?.instant || !root) return;
    const el = document.getElementById(target.anchor);
    if (!el) return;
    spyLockRef.current = performance.now() + 120;
    const rootTop = root.getBoundingClientRect().top;
    const top = el.getBoundingClientRect().top - rootTop + root.scrollTop - 24;
    let y = top;
    if (target.fraction) {
      const next = target.nextAnchor ? document.getElementById(target.nextAnchor) : null;
      if (next) {
        const nextTop = next.getBoundingClientRect().top - rootTop + root.scrollTop - 24;
        y = top + target.fraction * (nextTop - top);
      }
    }
    root.scrollTop = Math.max(0, y);
    if (target.bottom) root.scrollTop = root.scrollHeight;
  }, [scrollTarget, mountVersion]);

  useEffect(() => {
    if (!scrollTarget || scrollTarget.instant) return;
    const root = rootRef.current;
    if (!root) return;
    // 目标章还没懒挂载：先不滚，等 mountVersion 变化重试
    if (!document.getElementById(scrollTarget.anchor)) return;
    const align = () => {
      const el = document.getElementById(scrollTarget.anchor);
      if (!root || !el) return;
      const rootTop = root.getBoundingClientRect().top;
      root.scrollTop = Math.max(0, el.getBoundingClientRect().top - rootTop + root.scrollTop - 24);
    };
    // 直达一次（瞬时对齐）；之后每次章挂载（mountVersion 变化）由对齐循环纠偏。
    // 不用 smooth：长距离动画途中跨过的章陆续挂载撑高文档，目标位置一直漂，动画与对齐互相打架
    if (smoothDoneRef.current !== scrollTarget.nonce) {
      smoothDoneRef.current = scrollTarget.nonce;
      spyLockRef.current = performance.now() + 1000;
      align();
    }
    const start = performance.now();
    let quiet = 0;
    let finalTimer = 0;
    // 文档高度一变（章懒挂载撑高）就立即重新对齐，比轮询及时；稳定 600ms 或 3.5s 超时后停
    const ro = new ResizeObserver(() => {
      quiet = 0;
      align();
    });
    ro.observe(root.firstElementChild ?? root);
    const timer = window.setInterval(() => {
      quiet += 100;
      if (quiet >= 600 || performance.now() - start > 3500) {
        window.clearInterval(timer);
        ro.disconnect();
        align();
        // 停止后途经章仍可能完成挂载推挤目标；600ms 后再兜底对齐一次
        finalTimer = window.setTimeout(() => {
          align();
          measureRef.current();
        }, 600);
      }
    }, 100);
    return () => {
      window.clearInterval(timer);
      ro.disconnect();
      window.clearTimeout(finalTimer);
    };
  }, [scrollTarget, mountVersion]);

  // 浏览器式阅读：滚动时把当前可见章/小节同步给左栏高亮和右栏对话
  useEffect(() => {
    const root = rootRef.current;
    if (!active || !root || !chapters.length) return;
    let raf = 0;
    const measure = () => {
      raf = 0;
      // 快速切标签后，跳转的补量定时器仍可能到达；隐藏正文的零高度会被误判为滚到底。
      if (!root.clientHeight || performance.now() < spyLockRef.current) return;
      const rootTop = root.getBoundingClientRect().top;
      // 跳转锚点带 scroll-mt-6（24px），阈值要留出亚像素误差，否则刚跳过去时会被判成上一节
      const topProbe = 32;
      // 最后一屏的章标题永远越不过视口顶部；滚到底时直接以末章为当前章
      const atBottom = atBottomRef.current || root.scrollTop + root.clientHeight >= root.scrollHeight - 2;
      let current = chapters[0].id;
      if (atBottom) {
        current = chapters[chapters.length - 1].id;
      } else {
        for (const c of chapters) {
          const el = document.getElementById(chapterAnchorPrefix(c.id));
          if (!el) continue;
          if (el.getBoundingClientRect().top - rootTop <= topProbe) current = c.id;
          else break;
        }
      }
      let heading: string | null = null;
      const prefix = `${chapterAnchorPrefix(current)}-h`;
      const headings = root.querySelectorAll<HTMLElement>(`[id^="${prefix}"]`);
      for (const el of headings) {
        if (el.getBoundingClientRect().top - rootTop <= topProbe) heading = el.id;
        else break;
      }
      // 当前锚点向下越过视口顶的比例：交给编辑态换算源码行，模式切换不丢小节内部位置
      const currentAnchor = heading ?? chapterAnchorPrefix(current);
      const curEl = document.getElementById(currentAnchor);
      let nextEl: HTMLElement | null = null;
      if (heading) {
        const list = [...headings];
        const idx = list.findIndex((el) => el.id === heading);
        nextEl = idx >= 0 ? (list[idx + 1] ?? null) : null;
      } else {
        nextEl = headings[0] ?? null;
      }
      if (!nextEl) {
        const ci = chapters.findIndex((c) => c.id === current);
        const nextChapter = chapters[ci + 1];
        if (nextChapter) nextEl = document.getElementById(chapterAnchorPrefix(nextChapter.id));
      }
      let fraction = 0;
      if (curEl && nextEl) {
        const a = curEl.getBoundingClientRect().top - rootTop;
        const b = nextEl.getBoundingClientRect().top - rootTop;
        if (b > a) fraction = Math.min(1, Math.max(0, -a / (b - a)));
      }
      onVisibleChapter(current, heading, fraction, atBottom);
    };
    measureRef.current = measure;
    const onScroll = () => {
      atBottomRef.current = root.scrollTop + root.clientHeight >= root.scrollHeight - 2;
      if (!raf) raf = requestAnimationFrame(measure);
    };
    measure();
    root.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      root.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [active, chapters, onVisibleChapter, mountVersion]);

  if (!chapters.length) {
    return (
      <div className="flex h-full items-center justify-center text-[12px] text-neutral-400">
        还没有复习文档 — 在左栏课件行点「生成」
      </div>
    );
  }

  return (
    <div ref={rootRef} data-doc-scroll className="h-full overflow-y-auto [scrollbar-gutter:stable]">
      <article data-quote-source="chapter" className="mx-auto max-w-[860px] px-8 pb-20 pt-7">
        <h1 className="mb-4 text-[21px] font-semibold tracking-[-0.015em] text-[#171717]">{courseName}</h1>
        {intro ? <MarkdownView content={intro} figureMap={figureMap} /> : null}
        {chapters.map((c, i) => (
          <LazyChapter
            key={c.id}
            estimate={chapterEstimate(c.content)}
            force={i < 1 || isForced(c.id)}
            onMount={bumpMounted}
          >
            <section key={c.id}>
              <h2
                id={chapterAnchorPrefix(c.id)}
                className="mb-4 mt-6 scroll-mt-6 text-[19px] font-semibold tracking-[-0.01em] text-[#171717]"
              >
                {c.title}
              </h2>
              {/* 章内按 ### 小节分块懒挂载：首屏只渲染前两块，长章的首屏长任务被切小 */}
              {splitChapterBlocks(c.content).map((b, bi) => (
                <LazyBlock
                  key={bi}
                  estimate={chapterEstimate(b.text)}
                  force={bi < 2 || isForcedBlock(c.id, b)}
                  onMount={bumpMounted}
                >
                  <MarkdownView
                    content={b.text}
                    figureMap={figureMap}
                    anchorPrefix={chapterAnchorPrefix(c.id)}
                    anchorOffset={b.offset}
                  />
                </LazyBlock>
              ))}
            </section>
          </LazyChapter>
        ))}
      </article>
    </div>
  );
}

/** 课件：原始文件直接看（PDF / PPT 系列），其余格式给下载出口 */
export function FileView({ file, active = true }: { file?: WorkbenchFile; active?: boolean }) {
  if (!file) return null;
  const src = `/api/learn/files/${file.id}`;
  const memoryKey = `learn-file-position:${file.id}`;
  const kind = previewKind(file.ext);
  if (kind === "pdf") return <PdfView key={file.id} src={src} active={active} memoryKey={memoryKey} />;
  if (kind === "pptx") return <PptxView key={file.id} src={src} active={active} memoryKey={memoryKey} />;
  if (kind === "ppt") return <PptView key={file.id} src={src} active={active} memoryKey={memoryKey} />;
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3">
      <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-neutral-100 text-neutral-400">
        <Presentation className="h-5 w-5" />
      </span>
      <p className="max-w-[420px] truncate text-[13px] text-neutral-600">{file.name}</p>
      <a
        href={`/api/learn/files/${file.id}`}
        download={file.name}
        className="inline-flex items-center gap-1.5 rounded-lg bg-neutral-900 px-3 py-1.5 text-[12px] text-white transition-colors duration-300 hover:bg-neutral-700"
      >
        <Download className="h-3.5 w-3.5" />
        下载打开
      </a>
    </div>
  );
}

/** 左栏展开态：课程头 + 章节 / 题集 / 课件 三组（上传收在课件组头，选中行用描边卡片） */
