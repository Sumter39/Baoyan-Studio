"use client";

import { useEffect } from "react";

/** 开发模式的全量路由清单（与侧栏/抽屉入口一致） */
const ROUTES = [
  "/profile",
  "/materials",
  "/targets",
  "/targets/camp",
  "/targets/pre",
  "/targets/jiu",
  "/targets/other",
  "/advisors",
  "/statement",
  "/learn",
  "/ai",
  "/ai/model",
  "/ai/assign",
  "/ai/prompts",
  "/ai/stats",
  "/ai/usage",
];

/**
 * dev 路由预热：dev server 按需编译，首次点击页面要等编译；启动后在空闲时
 * 把所有路由静默请求一遍，让编译提前完成，首次点击即秒开。仅 dev 生效。
 */
export function DevRouteWarmer() {
  useEffect(() => {
    if (process.env.NODE_ENV === "production") return;
    if (sessionStorage.getItem("dev-routes-warmed")) return;
    sessionStorage.setItem("dev-routes-warmed", "1");

    let cancelled = false;
    const warm = (i: number) => {
      if (cancelled || i >= ROUTES.length) return;
      fetch(ROUTES[i], { priority: "low" })
        .catch(() => {})
        .finally(() => setTimeout(() => warm(i + 1), 150));
    };
    // 等当前页面渲染完、浏览器空闲后再开始，避免抢首屏资源
    const start = () => warm(0);
    if ("requestIdleCallback" in window) {
      requestIdleCallback(start, { timeout: 4000 });
    } else {
      setTimeout(start, 1500);
    }
    return () => {
      cancelled = true;
    };
  }, []);

  return null;
}
