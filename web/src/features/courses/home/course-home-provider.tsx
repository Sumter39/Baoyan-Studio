"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { putSetting } from "@/lib/synced-storage";
import { COURSE_HOME_PREFS_KEY } from "./prefs";
import { activeCourses, sortCourses } from "./sort";
import { CourseNavSortIndicator } from "./course-sort-control";
import { EMPTY_OVERLAY, type CourseHomeOp, type CourseHomeOverlay, type CourseHomePrefs, type CourseSummary } from "./types";

/** 服务端下发的侧栏课程投影（含状态字段；archived 由 archivedAt 规范成布尔） */
export type CourseNavCourse = {
  id: number;
  name: string;
  updatedAt: string;
  pinned: boolean;
  archived: boolean;
};

const LAST_COURSE_ROUTE_KEY = "learn:last-route";
let cachedLastCourseRoute: string | null | undefined;
const lastCourseRouteListeners = new Set<() => void>();

function subscribeLastCourseRoute(listener: () => void) {
  lastCourseRouteListeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    lastCourseRouteListeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

function getLastCourseRoute() {
  if (cachedLastCourseRoute === undefined) {
    try {
      cachedLastCourseRoute = localStorage.getItem(LAST_COURSE_ROUTE_KEY);
    } catch {
      cachedLastCourseRoute = null;
    }
  }
  return cachedLastCourseRoute ?? "";
}

function rememberCourseRoute(pathname: string) {
  const match = /^\/learn\/(\d+)$/.exec(pathname);
  if (pathname !== "/learn" && (!match || !Number.isSafeInteger(Number(match[1])))) return;
  try {
    localStorage.setItem(LAST_COURSE_ROUTE_KEY, pathname);
  } catch {
    // 隐私模式下写不进去，rail 回落课程主页
  }
  cachedLastCourseRoute = pathname;
  lastCourseRouteListeners.forEach((listener) => listener());
}

function useLastCourseRoute(pathname: string) {
  useEffect(() => rememberCourseRoute(pathname), [pathname]);
  return useSyncExternalStore(subscribeLastCourseRoute, getLastCourseRoute, () => "") || null;
}

type CourseHomeContextValue = {
  /** 界面偏好（排序/视图/每页行数），主区与侧栏共享 */
  prefs: CourseHomePrefs;
  setPrefs: (patch: Partial<CourseHomePrefs>) => void;
  /** 排序字段或方向变更的代数：主区监听它把当前页重置回第一页 */
  sortEpoch: number;
  /** 未落库的乐观操作覆盖层；主区套在自己的快照上，侧栏套在导航投影上 */
  overlay: CourseHomeOverlay;
  applyOp: (op: CourseHomeOp) => void;
  revertOp: (op: CourseHomeOp) => void;
  /** 侧栏消费：未存档课程按共享排序（置顶优先） */
  navCourses: CourseSummary[];
  /** 侧栏课程列表头的紧凑排序控件（该组无组名） */
  navSortControl: ReactNode;
  /** 左缘课程图标的目标：上次停留的课程页；课程已失效时回落主页 */
  courseRailHref: string;
};

const CourseHomeContext = createContext<CourseHomeContextValue | null>(null);

export function useCourseHome() {
  const value = useContext(CourseHomeContext);
  if (!value) throw new Error("CourseHomeProvider 缺失");
  return value;
}

export function CourseHomeProvider({
  initialPrefs,
  courses,
  children,
}: {
  /** SSR 从 AppSetting 读出的初值，避免刷新时侧栏顺序先跳变 */
  initialPrefs: CourseHomePrefs;
  courses: CourseNavCourse[];
  children: ReactNode;
}) {
  const [prefs, setPrefsState] = useState<CourseHomePrefs>(initialPrefs);
  const pathname = usePathname();
  const lastCourseRoute = useLastCourseRoute(pathname);
  // 用户本会话改过偏好后不再接受服务端值覆盖，避免 router.refresh 与偏好写入竞态时回跳
  const prefsDirty = useRef(false);
  const [sortEpoch, setSortEpoch] = useState(0);
  const [overlay, setOverlay] = useState<CourseHomeOverlay>(EMPTY_OVERLAY);

  // 服务端偏好更新（跨浏览器同步回填、刷新后）时跟随；本会话已手动改过则跳过
  useEffect(() => {
    if (prefsDirty.current) return;
    setPrefsState((current) => {
      const same = current.sortBy === initialPrefs.sortBy
        && current.direction === initialPrefs.direction
        && current.view === initialPrefs.view
        && current.pageSize === initialPrefs.pageSize;
      return same ? current : initialPrefs;
    });
  }, [initialPrefs]);

  // 偏好 write-through 到 AppSetting（localStorage 缓存 + 服务端），跨刷新、跨浏览器
  useEffect(() => {
    putSetting(COURSE_HOME_PREFS_KEY, JSON.stringify(prefs));
  }, [prefs]);

  const setPrefs = useCallback((patch: Partial<CourseHomePrefs>) => {
    prefsDirty.current = true;
    setPrefsState((current) => ({ ...current, ...patch }));
    if (patch.sortBy !== undefined || patch.direction !== undefined) setSortEpoch((epoch) => epoch + 1);
  }, []);

  const applyOp = useCallback((op: CourseHomeOp) => {
    setOverlay((current) => {
      switch (op.type) {
        case "rename":
          return { ...current, names: { ...current.names, [op.id]: op.name } };
        case "pin":
          return { ...current, pinned: { ...current.pinned, [op.id]: op.pinned } };
        case "archive":
          return { ...current, archived: { ...current.archived, [op.id]: op.archived } };
        case "delete":
          return { ...current, deleted: [...current.deleted, op.id] };
      }
    });
  }, []);

  const revertOp = useCallback((op: CourseHomeOp) => {
    setOverlay((current) => {
      switch (op.type) {
        case "rename": {
          if (!(op.id in current.names)) return current;
          const names = { ...current.names };
          delete names[op.id];
          return { ...current, names };
        }
        case "pin": {
          if (!(op.id in current.pinned)) return current;
          const pinned = { ...current.pinned };
          delete pinned[op.id];
          return { ...current, pinned };
        }
        case "archive": {
          if (!(op.id in current.archived)) return current;
          const archived = { ...current.archived };
          delete archived[op.id];
          return { ...current, archived };
        }
        case "delete":
          return { ...current, deleted: current.deleted.filter((id) => id !== op.id) };
      }
    });
  }, []);

  const navCourses = useMemo(() => {
    const deleted = new Set(overlay.deleted);
    const projected = courses
      .filter((course) => !deleted.has(course.id))
      .map((course) => ({
        ...course,
        name: overlay.names[course.id] ?? course.name,
        pinned: overlay.pinned[course.id] ?? course.pinned,
        archived: overlay.archived[course.id] ?? course.archived,
      }));
    return sortCourses(activeCourses(projected), prefs.sortBy, prefs.direction);
  }, [courses, overlay, prefs.sortBy, prefs.direction]);

  const courseRailHref = useMemo(() => {
    if (!lastCourseRoute || lastCourseRoute === "/learn") return "/learn";
    const id = Number(/^\/learn\/(\d+)$/.exec(lastCourseRoute)?.[1]);
    return navCourses.some((course) => course.id === id) ? lastCourseRoute : "/learn";
  }, [lastCourseRoute, navCourses]);

  const navSortControl = useMemo(
    () => (
      <CourseNavSortIndicator sortBy={prefs.sortBy} direction={prefs.direction} />
    ),
    [prefs.sortBy, prefs.direction],
  );

  const value = useMemo<CourseHomeContextValue>(
    () => ({ prefs, setPrefs, sortEpoch, overlay, applyOp, revertOp, navCourses, navSortControl, courseRailHref }),
    [prefs, setPrefs, sortEpoch, overlay, applyOp, revertOp, navCourses, navSortControl, courseRailHref],
  );

  return <CourseHomeContext.Provider value={value}>{children}</CourseHomeContext.Provider>;
}
