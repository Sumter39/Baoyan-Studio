"use client";

import { useRef } from "react";

/**
 * 跟随 tooltip 共享逻辑（热力日历 / 趋势图同款）：
 * 定位在光标附近并防溢出，首次出现跳过过渡避免从 (0,0) 滑入；显隐走 opacity。
 */
export function useFollowTip() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);

  const place = (x: number, y: number, first: boolean) => {
    const tipEl = tipRef.current;
    const wrap = wrapRef.current;
    if (!tipEl || !wrap) return;
    const w = tipEl.offsetWidth;
    const h = tipEl.offsetHeight;
    const maxX = wrap.clientWidth - w - 2;
    const maxY = wrap.clientHeight - h - 2;
    let px = x + 14;
    let py = y + 18;
    if (px > maxX) px = x - w - 14;
    if (py > maxY) py = y - h - 16;
    px = Math.max(2, px);
    py = Math.max(2, py);
    if (first) {
      // 首次出现：先无过渡定位到光标处，再恢复过渡，避免从 (0,0) 滑过来
      tipEl.style.transitionProperty = "opacity";
      tipEl.style.transform = `translate(${px}px, ${py}px)`;
      void tipEl.offsetWidth;
      tipEl.style.transitionProperty = "";
    } else {
      tipEl.style.transform = `translate(${px}px, ${py}px)`;
    }
  };

  /** 鼠标移动中显示：定位 + 渐显 */
  const show = (x: number, y: number, first: boolean) => {
    place(x, y, first);
    const tipEl = tipRef.current;
    if (tipEl) tipEl.style.opacity = "1";
  };

  const hide = () => {
    const tipEl = tipRef.current;
    if (tipEl) tipEl.style.opacity = "0";
  };

  return { wrapRef, tipRef, show, hide };
}
