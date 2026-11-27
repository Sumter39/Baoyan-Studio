"use client";

import { useRouter } from "next/navigation";
import { BookOpen, Grid2X2, List, Menu, Plus, Search, X } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Input } from "@/components/ui/input";
import { Tip } from "@/components/ui/tooltip";
import { ShimmerButton } from "@/components/ui/shimmer-button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { cn } from "@/lib/utils";
import { toast } from "@/lib/toast";
import { readSessionMemory, writeSessionMemory } from "@/hooks/use-scroll-memory";
import { useCourseHome } from "@/features/courses/home/course-home-provider";
import { CourseSortControl } from "@/features/courses/home/course-sort-control";
import { CoursePagination } from "@/features/courses/home/course-pagination";
import { CourseCard } from "@/features/courses/home/course-card";
import { CourseCreateDialog, type UploadMode } from "@/features/courses/home/course-create-dialog";
import { activeCourses, applyOverlay, searchCourses, sortCourses } from "@/features/courses/home/sort";
import type { CourseHomeOp, CourseSummary, CourseViewMode } from "@/features/courses/home/types";

const HOME_POSITION_KEY = "learn-home-position";

function NewCourseButton({ onOpen }: { onOpen: () => void }) {
  return (
    <ShimmerButton
      type="button"
      onClick={onOpen}
      className="transition-[background-color,box-shadow,transform] duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 focus-visible:ring-offset-2 focus-visible:ring-offset-white active:scale-[0.98] active:duration-150 motion-reduce:transform-none"
    >
      <Plus size={15} strokeWidth={2} aria-hidden="true" />
      新建课程
    </ShimmerButton>
  );
}

/**
 * 课程主页主区（/learn）：预览视觉 + 真实数据与 API。
 * 外壳（侧栏/滚动容器）复用根布局；排序、视图、每页行数走共享偏好，搜索、页码与外层滚动按本次会话恢复。
 */
export function CourseHomeClient({ courses }: { courses: CourseSummary[] }) {
  const router = useRouter();
  const { prefs, setPrefs, sortEpoch, overlay, applyOp, revertOp } = useCourseHome();
  const { sortBy, direction, view, pageSize } = prefs;

  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [positionHydrated, setPositionHydrated] = useState(false);
  // 侧栏排序控件改动共享偏好时，主区回第一页：渲染期比较代数重置（React 官方 adjust-state 模式）
  const [seenSortEpoch, setSeenSortEpoch] = useState(sortEpoch);
  if (seenSortEpoch !== sortEpoch) {
    setSeenSortEpoch(sortEpoch);
    setPage(1);
  }
  const [renamingId, setRenamingId] = useState<number | null>(null);
  const [renameText, setRenameText] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<CourseSummary | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [uploadMode, setUploadMode] = useState<UploadMode>("summary");
  const [uploadFiles, setUploadFiles] = useState<File[]>([]);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const memory = readSessionMemory<{ query?: string; page?: number }>(HOME_POSITION_KEY);
    if (memory) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (typeof memory.query === "string") setQuery(memory.query);
      if (Number.isInteger(memory.page) && (memory.page ?? 0) > 0) setPage(memory.page!);
    }
    setPositionHydrated(true);
  }, []);

  useEffect(() => {
    if (positionHydrated) writeSessionMemory(HOME_POSITION_KEY, { query, page });
  }, [page, positionHydrated, query]);

  useLayoutEffect(() => {
    const root = document.querySelector<HTMLElement>("[data-scroll-root]");
    if (!root) return;
    let restoreFrame = 0;
    try {
      const saved = Number(sessionStorage.getItem(`${HOME_POSITION_KEY}:scroll`));
      if (Number.isFinite(saved) && saved > 0) {
        root.scrollTop = saved;
        restoreFrame = requestAnimationFrame(() => { root.scrollTop = saved; });
      }
    } catch {
      // 无记忆时保持默认位置
    }
    let raf = 0;
    let lastValue = root.scrollTop;
    const save = () => {
      raf = 0;
      try {
        sessionStorage.setItem(`${HOME_POSITION_KEY}:scroll`, String(lastValue));
      } catch {
        // 隐私模式或存储满时退化为本次页面内状态
      }
    };
    const onScroll = () => {
      lastValue = root.scrollTop;
      if (!raf) raf = requestAnimationFrame(save);
    };
    root.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      if (restoreFrame) cancelAnimationFrame(restoreFrame);
      if (raf) cancelAnimationFrame(raf);
      save();
      root.removeEventListener("scroll", onScroll);
    };
  }, []);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchRef.current?.focus();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const baseCourses = useMemo(() => applyOverlay(courses, overlay), [courses, overlay]);
  const active = useMemo(() => activeCourses(baseCourses), [baseCourses]);

  const visibleCourses = useMemo(
    () => sortCourses(searchCourses(active, query), sortBy, direction),
    [active, query, sortBy, direction],
  );
  const pageCount = Math.max(1, Math.ceil(visibleCourses.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pagedCourses = visibleCourses.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  function changeView(next: CourseViewMode) {
    if (next === view) return;
    const update = () => flushSync(() => setPrefs({ view: next }));
    const startViewTransition = (document as Document & {
      startViewTransition?: (callback: () => void) => unknown;
    }).startViewTransition;
    if (!startViewTransition || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      update();
      return;
    }
    startViewTransition.call(document, update);
  }

  function openUpload(mode: UploadMode, files: File[] = []) {
    setUploadMode(mode);
    setUploadFiles(files);
    setDialogOpen(true);
  }

  function requestRename(course: CourseSummary) {
    setRenamingId(course.id);
    setRenameText(course.name);
  }

  /** 乐观套用 op → 调 API；失败回滚并保持静默（重命名/置顶不弹 Toast） */
  async function patchCourse(id: number, body: Record<string, unknown>, op: CourseHomeOp, successToast?: string) {
    applyOp(op);
    try {
      const response = await fetch(`/api/learn/courses/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await response.json() as { ok?: boolean; error?: string };
      if (!response.ok || !result.ok) throw new Error(result.error ?? "操作失败");
      // refresh 只做服务端对齐，不作为成功回执
      router.refresh();
      if (successToast) toast.success(successToast);
      return true;
    } catch {
      revertOp(op);
      return false;
    }
  }

  async function commitRename() {
    if (renamingId === null) return;
    const id = renamingId;
    const name = renameText.trim();
    setRenamingId(null);
    if (!name) return;
    const current = baseCourses.find((course) => course.id === id);
    if (!current || name === current.name) return;
    await patchCourse(id, { name }, { type: "rename", id, name });
  }

  function togglePin(course: CourseSummary) {
    void patchCourse(course.id, { pinned: !course.pinned }, { type: "pin", id: course.id, pinned: !course.pinned });
    setPage(1);
  }

  function archiveCourse(course: CourseSummary) {
    void patchCourse(course.id, { archived: true }, { type: "archive", id: course.id, archived: true }, "课程已存档");
    setPage(1);
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    const id = deleteTarget.id;
    setActionBusy(true);
    try {
      const response = await fetch(`/api/learn/courses/${id}`, { method: "DELETE" });
      const result = await response.json() as { ok?: boolean; error?: string };
      if (!response.ok || !result.ok) throw new Error(result.error ?? "删除失败");
      applyOp({ type: "delete", id });
      setPage(1);
      setDeleteTarget(null);
      toast.success("课程已删除");
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "删除失败");
    } finally {
      setActionBusy(false);
    }
  }

  return (
    <>
      <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between gap-4 border-b border-neutral-200/70 bg-white px-4 sm:px-7 lg:px-8">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            aria-label="打开课程导航"
            onClick={() => window.dispatchEvent(new CustomEvent("sidebar:toggle"))}
            className="flex size-10 shrink-0 items-center justify-center rounded-lg text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900 lg:hidden"
          >
            <Menu className="size-[18px]" />
          </button>
          <div className="flex items-center gap-2.5">
            <BookOpen className="size-4 text-neutral-500" strokeWidth={1.7} />
            <span className="truncate text-[13px] font-medium text-neutral-700">课程学习</span>
          </div>
        </div>
      </header>

      <div className="mx-auto w-full max-w-[1180px] px-5 pb-14 pt-8 sm:px-8 sm:pt-10 lg:px-10 lg:pt-12">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-baseline gap-3">
            <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.035em] text-neutral-900 sm:text-[30px]">课程主页</h1>
          </div>
          <NewCourseButton onOpen={() => openUpload("summary")} />
        </div>

        <section id="course-library" className="mt-9 scroll-mt-6">
          <div className="flex flex-col gap-4 pb-4 xl:flex-row xl:items-center xl:justify-between">
            <div className="flex items-center gap-3">
              <h2 className="text-[14px] font-semibold text-neutral-800">全部课程</h2>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="relative w-full sm:w-[248px]">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-neutral-500" />
                <Input ref={searchRef} type="search" value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} placeholder="搜索课程" aria-label="搜索课程" className="h-10 rounded-[9px] border-neutral-200 bg-white pl-9 pr-3 text-[12px] text-neutral-700 shadow-none placeholder:text-neutral-400" />
                {query ? <button type="button" aria-label="清除搜索" onClick={() => { setQuery(""); setPage(1); }} className="absolute right-2 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded text-neutral-500 hover:bg-neutral-100 hover:text-neutral-800"><X className="size-3" /></button> : null}
              </div>
              <div className="flex items-center gap-2">
                <CourseSortControl
                  sortBy={sortBy}
                  direction={direction}
                  onSortByChange={(value) => { setPrefs({ sortBy: value }); setPage(1); }}
                  onDirectionChange={() => { setPrefs({ direction: direction === "desc" ? "asc" : "desc" }); setPage(1); }}
                />
                <div className="flex h-10 items-center rounded-[9px] border border-neutral-200 bg-white p-1">
                  <Tip label="网格视图"><button type="button" aria-label="网格视图" aria-pressed={view === "grid"} onClick={() => changeView("grid")} className={cn("flex size-8 items-center justify-center rounded-[7px] transition-colors", view === "grid" ? "bg-neutral-100 text-neutral-800" : "text-neutral-500 hover:text-neutral-800")}><Grid2X2 className="size-3.5" /></button></Tip>
                  <Tip label="列表视图"><button type="button" aria-label="列表视图" aria-pressed={view === "list"} onClick={() => changeView("list")} className={cn("flex size-8 items-center justify-center rounded-[7px] transition-colors", view === "list" ? "bg-neutral-100 text-neutral-800" : "text-neutral-500 hover:text-neutral-800")}><List className="size-3.5" /></button></Tip>
                </div>
              </div>
            </div>
          </div>

          {visibleCourses.length ? (
            <div
              className={cn(
                "mt-5 grid",
                view === "grid" ? "gap-4 md:grid-cols-2 xl:grid-cols-3" : "grid-cols-1 gap-3",
              )}
            >
              {pagedCourses.map((course) => (
                <div
                  key={course.id}
                  className="min-w-0"
                  style={{ viewTransitionName: `course-card-${course.id}` }}
                >
                  <CourseCard
                    course={course}
                    list={view === "list"}
                    renaming={renamingId === course.id}
                    renameText={renameText}
                    onRenameChange={setRenameText}
                    onRenameCommit={() => void commitRename()}
                    onRenameCancel={() => setRenamingId(null)}
                    onRequestRename={requestRename}
                    onTogglePin={togglePin}
                    onArchive={archiveCourse}
                    onDelete={setDeleteTarget}
                  />
                </div>
              ))}
            </div>
          ) : (
            <div className="mt-5 flex min-h-[220px] flex-col items-center justify-center rounded-2xl border border-dashed border-neutral-200 bg-white px-6 text-center">
              <span className="flex size-11 items-center justify-center rounded-xl bg-neutral-100 text-neutral-500"><Search className="size-[18px]" /></span>
              <h3 className="mt-4 text-[14px] font-medium text-neutral-700">{query ? "没有匹配的课程" : "还没有课程"}</h3>
              {query ? <button type="button" onClick={() => { setQuery(""); setPage(1); }} className="mt-4 h-9 rounded-lg border border-neutral-200 px-4 text-[11px] font-medium text-neutral-700 transition-colors hover:bg-neutral-50">清除搜索</button> : null}
            </div>
          )}
          <CoursePagination
            page={currentPage}
            pageCount={pageCount}
            pageSize={pageSize}
            total={visibleCourses.length}
            onPageChange={setPage}
            onPageSizeChange={(size) => { setPrefs({ pageSize: size }); setPage(1); }}
          />
        </section>
      </div>

      <ConfirmDialog
        open={deleteTarget !== null}
        title="删除课程"
        subtitle={deleteTarget?.name}
        description="课程章节、课件和对话记录将一并删除，无法恢复。"
        confirmText="删除"
        busy={actionBusy}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
      />
      {dialogOpen ? <CourseCreateDialog initialMode={uploadMode} initialFiles={uploadFiles} onClose={() => setDialogOpen(false)} /> : null}
    </>
  );
}
