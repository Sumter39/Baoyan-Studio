"use client";

import type { LucideIcon } from "lucide-react";

/**
 * 页面级顶栏标题覆写：详情页这类「标题要读数据」的页面在挂载时写入，
 * SiteHeader 用 useSyncExternalStore 订阅；卸载时清空。
 */
export type PageTitleOverride = { name: string; icon: LucideIcon } | null;

let current: PageTitleOverride = null;
const listeners = new Set<() => void>();

export function setPageTitle(v: PageTitleOverride) {
  if (current?.name === v?.name && current?.icon === v?.icon) return;
  current = v;
  listeners.forEach((l) => l());
}

export function subscribePageTitle(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function getPageTitle(): PageTitleOverride {
  return current;
}
