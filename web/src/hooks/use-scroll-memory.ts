"use client";

import { useEffect, useLayoutEffect, useRef } from "react";

export function readSessionMemory<T>(key: string): T | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function writeSessionMemory<T>(key: string, value: T) {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // 隐私模式或存储满时退化为本次页面内状态
  }
}

export function removeSessionMemory(key: string) {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.removeItem(key);
  } catch {
    // 清理失败不影响当前操作
  }
}

export function useScrollMemory(key: string | null, active: boolean, ready = true, axis: "top" | "left" = "top") {
  const ref = useRef<HTMLDivElement | null>(null);
  const property = axis === "left" ? "scrollLeft" : "scrollTop";

  useLayoutEffect(() => {
    if (!active || !ready || !key) return;
    const el = ref.current;
    if (!el) return;
    try {
      const saved = Number(sessionStorage.getItem(key));
      if (Number.isFinite(saved) && saved > 0) el[property] = saved;
    } catch {
      // 无记忆时保持默认位置
    }
  }, [active, key, property, ready]);

  useEffect(() => {
    if (!active || !ready || !key) return;
    const el = ref.current;
    if (!el) return;
    let raf = 0;
    let lastValue = el[property];
    const save = () => {
      raf = 0;
      try {
        sessionStorage.setItem(key, String(lastValue));
      } catch {
        // 隐私模式或存储满时退化为本次页面内状态
      }
    };
    const onScroll = () => {
      lastValue = el[property];
      if (!raf) raf = requestAnimationFrame(save);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      if (raf) cancelAnimationFrame(raf);
      save();
      el.removeEventListener("scroll", onScroll);
    };
  }, [active, key, property, ready]);

  return ref;
}
