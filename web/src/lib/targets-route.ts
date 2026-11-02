"use client";

import { useEffect, useSyncExternalStore } from "react";

/** 院校分区里能"停留"的列表页，详情页要还原到其中之一 */
export const TARGET_LIST_ROUTES = [
  "/targets",
  "/targets/camp",
  "/targets/pre",
  "/targets/jiu",
  "/targets/other",
];

const STORAGE_KEY = "targets:last-route";

// localStorage 外部存储 + 内存快照，供 useSyncExternalStore 读取
let cached: string | null | undefined;
const listeners = new Set<() => void>();

function subscribe(cb: () => void) {
  listeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
}

function getSnapshot() {
  if (cached === undefined) {
    try {
      cached = localStorage.getItem(STORAGE_KEY);
    } catch {
      cached = null;
    }
  }
  return cached ?? "";
}

export function rememberTargetsRoute(pathname: string) {
  if (!TARGET_LIST_ROUTES.includes(pathname)) return;
  try {
    localStorage.setItem(STORAGE_KEY, pathname);
  } catch {
    // 隐私模式下写不进去，退化成默认高亮
  }
  cached = pathname;
  listeners.forEach((l) => l());
}

/**
 * 院校详情页的 URL 里只有 id：靠上一次停留的列表页还原侧栏高亮、返回目标，
 * 而不是一律跳回「院校总览」。无历史时返回 null。
 */
export function useLastTargetsRoute(pathname: string) {
  useEffect(() => rememberTargetsRoute(pathname), [pathname]);
  return useSyncExternalStore(subscribe, getSnapshot, () => "") || null;
}
