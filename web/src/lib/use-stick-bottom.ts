"use client";

import { useEffect, useRef, useState, type RefObject } from "react";

/**
 * 生成直播预览的贴底跟随：内容逐帧平滑增长不触发 scroll 事件，靠 rAF 持续把
 * 「处于底部」的容器拉到最新底部；回到底部自动恢复——「在底部 = 想待在底部」。
 *
 * 解除跟随只认用户意图（滚轮上滑 / 上翻按键 / 拖滚动条期间上移），不按位置判：
 * 插图插入上方、浏览器滚动锚定、分块重排等程序性滚动都会产生「不在底部」的
 * scroll 事件，按位置判会误把贴底用户摁停在原地。
 */
export function useStickBottom(ref: RefObject<HTMLElement | null>, active: boolean) {
  const followRef = useRef(true);
  const [follow, setFollow] = useState(true);
  const ignoreUntilRef = useRef(0);
  const draggingRef = useRef(false);
  const change = (v: boolean) => {
    if (followRef.current !== v) {
      followRef.current = v;
      setFollow(v);
    }
  };

  useEffect(() => {
    const el = ref.current;
    if (!el || !active) return;
    const atBottom = () => el.scrollTop + el.clientHeight >= el.scrollHeight - 4;
    const onScroll = () => {
      // 「回到底部」平滑动画期间只跟随落底，不判离开
      if (performance.now() < ignoreUntilRef.current) {
        if (atBottom()) change(true);
        return;
      }
      // 拖滚动条是明确的用户滚动：拖动期间按位置判（上移=离开，到顶=恢复）
      if (draggingRef.current) {
        change(atBottom());
        return;
      }
      // 非拖动的 scroll 事件（程序贴底 / 锚定调整 / 内容重排）只用于「落底恢复」
      if (atBottom()) change(true);
    };
    const onWheel = (e: WheelEvent) => {
      if (e.deltaY < 0) change(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowUp" || e.key === "PageUp" || e.key === "Home") change(false);
    };
    // 滚动条拖动没有独立事件：按下落在滚动条区域即进入拖动态
    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const rect = el.getBoundingClientRect();
      const onBar = e.clientX >= rect.left + el.clientWidth - 20 && e.clientY >= rect.top && e.clientY <= rect.bottom;
      if (!onBar) return;
      draggingRef.current = true;
      const up = () => {
        draggingRef.current = false;
        window.removeEventListener("pointerup", up);
      };
      window.addEventListener("pointerup", up);
    };
    const onTouchStart = () => {
      draggingRef.current = true;
    };
    const onTouchEnd = () => {
      draggingRef.current = false;
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    el.addEventListener("wheel", onWheel, { passive: true });
    el.addEventListener("keydown", onKey);
    el.addEventListener("pointerdown", onPointerDown);
    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchend", onTouchEnd);
    let raf = 0;
    const tick = () => {
      if (
        followRef.current &&
        performance.now() >= ignoreUntilRef.current &&
        el.scrollHeight > el.clientHeight &&
        !atBottom()
      ) {
        el.scrollTop = el.scrollHeight;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      el.removeEventListener("scroll", onScroll);
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("keydown", onKey);
      el.removeEventListener("pointerdown", onPointerDown);
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchend", onTouchEnd);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [ref, active]);

  const scrollToBottom = () => {
    const el = ref.current;
    if (!el) return;
    ignoreUntilRef.current = performance.now() + 1200;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    change(true);
  };

  return { followRef, follow, scrollToBottom };
}
