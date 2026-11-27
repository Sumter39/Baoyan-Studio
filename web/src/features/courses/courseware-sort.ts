/**
 * 课件排序的唯一实现：管理页表格与工作台侧栏共用同一份比较器与排序偏好，
 * 保证「管理页改排序 → 侧栏顺序随动」。偏好按课程经 putSetting 持久化到服务端（localStorage 做同步缓存）。
 */

import { putSetting } from "@/lib/synced-storage";

export type CoursewareSortKey = "name" | "uploadedAt" | "generatedAt" | "custom";
export type CoursewareSortDir = "asc" | "desc";
export type CoursewareSort = { key: CoursewareSortKey; dir: CoursewareSortDir };

export const COURSEWARE_SORT_KEYS: CoursewareSortKey[] = ["name", "uploadedAt", "generatedAt", "custom"];
export const FIRST_DIR: Record<CoursewareSortKey, CoursewareSortDir> = { name: "asc", uploadedAt: "desc", generatedAt: "desc", custom: "asc" };
export const DEFAULT_COURSEWARE_SORT: CoursewareSort = { key: "uploadedAt", dir: "desc" };

/** 代码层自定义比较器：custom 模式直接传函数接管排序 */
export type CoursewareCompare<T> = (a: T, b: T) => number;

const cache = new Map<string, CoursewareSort>();
const listeners = new Set<() => void>();

const storeKey = (courseId: number) => `courseware-sort:${courseId}`;
// 自定义比较函数原文：面板输入、调用方编译；切换回普通排序后再切回时保留
const customStoreKey = (courseId: number) => `courseware-custom:${courseId}`;
const emit = () => listeners.forEach((cb) => cb());

/** 中文名自然序：numeric 让 Lec2 排在 Lec10 前，sensitivity base 忽略大小写差异 */
const nameCollator = new Intl.Collator("zh-Hans-CN", { numeric: true, sensitivity: "base" });

const nameAscCompare = <T extends { id: number; name: string }>(a: T, b: T) => {
  const cmp = nameCollator.compare(a.name, b.name);
  return cmp ? cmp : b.id - a.id;
};

/**
 * 把面板输入的代码编译为可执行比较器：唯一约定是完整定义名为 userSort 的函数，
 * 参数为两个课件行对象（含 name / id），返回负数/零/正数——与 C++ qsort 比较回调同款约定。
 * 单用户本地应用，输入即本人；仍限定为定义一处入口函数，不做通用脚本执行。
 * 编译失败或冒烟运行抛错返回 null，调用方据此提示并拒绝保存。
 */
export function compileCoursewareCompare<T extends { id: number; name: string }>(code: string): CoursewareCompare<T> | null {
  const trimmed = code.trim();
  if (!trimmed) return null;
  // 唯一约定：完整定义名为 userSort 的比较函数；参数是两个课件行对象（含 name / id），返回负数/零/正数
  if (!/\bfunction\s+userSort\b|\buserSort\s*=(?!=)/.test(trimmed)) return null;
  try {
    const factory = new Function(`"use strict";\n${trimmed};\nreturn typeof userSort === "function" ? userSort : null;`) as () => CoursewareCompare<T> | null;
    const fn = factory();
    if (typeof fn !== "function") return null;
    // 冒烟：给最小行结构跑一次，构造期就会抛错的直接判无效
    fn({ id: 1, name: "" } as T, { id: 2, name: "" } as T);
    return fn;
  } catch {
    return null;
  }
}

function readSort(key: string): CoursewareSort {
  const cached = cache.get(key);
  if (cached) return cached;
  let v = DEFAULT_COURSEWARE_SORT;
  try {
    const raw = window.localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<CoursewareSort>;
      if (
        COURSEWARE_SORT_KEYS.includes(parsed.key as CoursewareSortKey) &&
        (parsed.dir === "asc" || parsed.dir === "desc")
      )
        v = { key: parsed.key as CoursewareSortKey, dir: parsed.dir };
    }
  } catch {
    // 忽略坏数据，按默认排序
  }
  cache.set(key, v);
  return v;
}

/** 管理页排序变化与外部 storage 变化都通知；side 栏读到同一份偏好 */
function subscribeSort(cb: () => void) {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (!e.key || e.key.startsWith("courseware-sort:") || e.key.startsWith("courseware-custom:")) {
      cache.clear();
      cb();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", onStorage);
  };
}

/** 写入排序偏好（管理页排序钮唯一入口）；同键再点翻转方向 */
export function writeCoursewareSort(courseId: number, key: CoursewareSortKey, prev?: CoursewareSort) {
  const dir = prev && prev.key === key ? (prev.dir === "asc" ? "desc" : "asc") : FIRST_DIR[key];
  const next: CoursewareSort = { key, dir };
  const k = storeKey(courseId);
  cache.set(k, next);
  putSetting(k, JSON.stringify(next));
  emit();
  return next;
}

export const readCoursewareSort = (courseId: number) => readSort(storeKey(courseId));
export const subscribeCoursewareSort = subscribeSort;

/** 自定义比较函数原文（面板输入）；写入/清除都通知，与排序偏好共用同一批 listeners */
export const readCoursewareCustom = (courseId: number) => {
  try {
    return window.localStorage.getItem(customStoreKey(courseId)) ?? "";
  } catch {
    return "";
  }
};

export function writeCoursewareCustom(courseId: number, value: string) {
  putSetting(customStoreKey(courseId), value.trim());
  emit();
}

/** 排序计算（管理页表格与侧栏课件列表共用）：时间按 ISO 值比；空值双向置底；相同值按 id 降序。
 *  custom 忽略 dir（面板保存本身就是唯一语义，无反向概念）：传比较函数完全接管；
 *  未传（或编译失败）回退名称自然序。纯函数：复制 rows，不修改入参，不读写 storage。 */
export function sortCourseware<T extends { id: number; name: string; uploadedAt?: string | null; generatedAt?: string | null }>(
  rows: T[],
  sort: CoursewareSort,
  compare?: CoursewareCompare<T>,
): T[] {
  const arr = [...rows];
  const { key } = sort;
  const mul = sort.dir === "asc" ? 1 : -1;
  if (key === "custom") {
    arr.sort(compare ?? nameAscCompare);
    return arr;
  }
  arr.sort((a, b) => {
    if (key === "name") {
      const cmp = nameCollator.compare(a.name, b.name);
      return cmp ? cmp * mul : b.id - a.id;
    }
    const av = a[key];
    const bv = b[key];
    if (av && bv) {
      const cmp = av.localeCompare(bv);
      return cmp ? cmp * mul : b.id - a.id;
    }
    if (av || bv) return av ? -1 : 1;
    return b.id - a.id;
  });
  return arr;
}
