"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";

type DragState = {
  key: string;
  width: number;
  height: number;
  grabDX: number;
  grabDY: number;
};

/**
 * 卡片列表拖拽排序（与材料库同一套指针拖拽机制）：
 * 把手上按下 → 移动 5px 激活 → 真实卡片原地转 fixed 跟随指针 →
 * 纵向列表按「整卡越过相邻卡边缘」换位，网格（axis="both"）按「指针落在哪张卡上」换位 →
 * 松手把新顺序交给 onPersist 落库。
 *
 * 消费方负责渲染：把手的 onPointerDown 接 hook 的 onHandlePointerDown；
 * 激活中的卡片加 fixed 影子样式并在其后渲染等高占位块。
 */
export function useCardDrag(opts: {
  /** 当前数据顺序的 key 列表 */
  keys: string[];
  /** 换位判定轴向：y=纵向列表（默认），both=网格 */
  axis?: "y" | "both";
  /** 松手时顺序有变化才调用 */
  onPersist: (ordered: string[]) => void;
}) {
  const { keys, axis = "y", onPersist } = opts;
  const names = keys;
  const namesKey = names.join("\n");
  const namesVersion = useMemo(() => Symbol(namesKey), [namesKey]);
  const namesRef = useRef(names);
  const persistRef = useRef(onPersist);
  const namesVersionRef = useRef(namesVersion);

  // 拖拽产生的本地顺序；keys 变化时由版本身份自然失效，rAF 回调仍从 ref 读最新值。
  const [orderState, setOrderState] = useState<{ version: symbol; list: string[] | null }>({
    version: namesVersion,
    list: null,
  });
  const order = orderState.version === namesVersion ? orderState.list : null;
  const orderRef = useRef<string[] | null>(null);
  useLayoutEffect(() => {
    const changed = namesVersionRef.current !== namesVersion;
    namesVersionRef.current = namesVersion;
    namesRef.current = names;
    persistRef.current = onPersist;
    if (changed) orderRef.current = null;
  }, [namesVersion, names, onPersist]);
  const applyOrder = (list: string[] | null) => {
    orderRef.current = list;
    setOrderState({ version: namesVersionRef.current, list });
  };

  const ordered = order
    ? [...order.filter((k) => names.includes(k)), ...names.filter((k) => !order.includes(k))]
    : names;

  const [drag, setDrag] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const setDragBoth = (d: DragState | null) => {
    dragRef.current = d;
    setDrag(d);
  };
  const pendingRef = useRef<{
    key: string;
    startX: number;
    startY: number;
    rect: DOMRect;
    grabDX: number;
    grabDY: number;
  } | null>(null);
  const posRef = useRef<{ x: number; y: number } | null>(null);
  const cardEls = useRef(new Map<string, HTMLElement>());
  const rafRef = useRef<number | null>(null);
  const scrollParentRef = useRef<HTMLElement | null>(null);
  const winHandlersRef = useRef<{
    move: (e: PointerEvent) => void;
    up: () => void;
    cancel: () => void;
  } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const prevRectsRef = useRef<Map<string, DOMRect> | null>(null);

  /** 找最近的可滚动祖先 */
  function findScrollParent(el: HTMLElement | null): HTMLElement | null {
    let p = el?.parentElement;
    while (p) {
      const s = getComputedStyle(p);
      if (/(auto|scroll)/.test(s.overflowY) && p.scrollHeight > p.clientHeight) return p;
      p = p.parentElement;
    }
    return document.scrollingElement as HTMLElement | null;
  }

  /** 换位判定。y 轴：被拖卡整卡越过相邻卡边缘即换位；both：拖动卡中心越过相邻卡中心线才换位。
   *  换位后 220ms 冷却——FLIP 让位动画期间 getBoundingClientRect 带着变换矩阵，立即再判定会来回震荡。 */
  const lastSwapAtRef = useRef(0);
  function maybeReorder() {
    const d = dragRef.current;
    const pm = posRef.current;
    if (!d || !pm) return;
    if (performance.now() - lastSwapAtRef.current < 220) return;
    const list = orderRef.current ?? namesRef.current;
    const from = list.indexOf(d.key);
    if (from === -1) return;
    let target: number | null = null;
    if (axis === "both") {
      // 网格与行同一套占比规则：幽灵与哪张卡的重叠面积超过自身面积的一半，就换到哪张卡
      // （卡间不重叠，>50% 者唯一；抓握点偏移不影响——看的是 ghost 实际盖住了谁）
      const dTop = pm.y - d.grabDY;
      const dLeft = pm.x - d.grabDX;
      const dBottom = dTop + d.height;
      const dRight = dLeft + d.width;
      let best: number | null = null;
      let bestRatio = 0.5;
      for (const k of list) {
        if (k === d.key) continue;
        const el = cardEls.current.get(k);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        const ox = Math.min(dRight, r.right) - Math.max(dLeft, r.left);
        const oy = Math.min(dBottom, r.bottom) - Math.max(dTop, r.top);
        if (ox <= 0 || oy <= 0) continue;
        const ratio = (ox * oy) / (d.width * d.height);
        if (ratio > bestRatio) {
          bestRatio = ratio;
          best = list.indexOf(k);
        }
      }
      // target 语义 = 「插到 list 的哪个下标」：向后换插到该卡之后，向前换插到该卡之前
      if (best !== null) target = best > from ? best + 1 : best;
    } else {
      const dTop = pm.y - d.grabDY;
      const dBottom = dTop + d.height;
      // 幽灵与哪一行的重叠超过自身高度的一半，就换到哪一行（行间不重叠，占比最大者唯一）
      let best: number | null = null;
      let bestRatio = 0.5;
      for (const k of list) {
        if (k === d.key) continue;
        const el = cardEls.current.get(k);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        const overlap = Math.min(dBottom, r.bottom) - Math.max(dTop, r.top);
        if (overlap <= 0) continue;
        const ratio = overlap / d.height;
        if (ratio > bestRatio) {
          bestRatio = ratio;
          best = list.indexOf(k);
        }
      }
      // target 语义 = 「插到 list 的哪个下标」：向后换插到该行之后，向前换插到该行之前
      if (best !== null) target = best > from ? best + 1 : best;
    }
    if (target === null || target === from) return;
    const rest = list.filter((k) => k !== d.key);
    const at = target > from ? target - 1 : target;
    applyOrder([...rest.slice(0, at), d.key, ...rest.slice(at)]);
    lastSwapAtRef.current = performance.now();
  }

  function schedule() {
    if (rafRef.current === null) rafRef.current = requestAnimationFrame(processMove);
  }

  function processMove() {
    rafRef.current = null;
    const pm = posRef.current;
    const p = pendingRef.current;
    if (!pm || !p) return;
    const d = dragRef.current;
    if (!d) {
      if (Math.hypot(pm.x - p.startX, pm.y - p.startY) < 5) return;
      setDragBoth({
        key: p.key,
        width: p.rect.width,
        height: p.rect.height,
        grabDX: p.grabDX,
        grabDY: p.grabDY,
      });
      const el = cardEls.current.get(p.key) ?? listRef.current;
      scrollParentRef.current = el ? findScrollParent(el) : null;
    }
    const dd = dragRef.current;
    if (!dd) return;
    const el =
      cardEls.current.get(dd.key) ??
      listRef.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(dd.key)}"]`) ??
      null;
    if (el) {
      el.style.left = `${pm.x - dd.grabDX}px`;
      el.style.top = `${pm.y - dd.grabDY}px`;
    }
    maybeReorder();

    // 指针贴近滚动容器边缘时持续自动滚动
    const sc = scrollParentRef.current;
    if (!sc) return;
    const r = sc.getBoundingClientRect();
    const EDGE = 48;
    let dy = 0;
    if (pm.y < r.top + EDGE) dy = -Math.ceil((r.top + EDGE - pm.y) / 5);
    else if (pm.y > r.bottom - EDGE) dy = Math.ceil((pm.y - (r.bottom - EDGE)) / 5);
    if (dy !== 0 && sc.scrollHeight > sc.clientHeight) {
      const before = sc.scrollTop;
      sc.scrollTop = before + dy;
      if (sc.scrollTop !== before) schedule();
    }
  }

  function endDrag(persist: boolean) {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    const h = winHandlersRef.current;
    if (h) {
      window.removeEventListener("pointermove", h.move);
      window.removeEventListener("pointerup", h.up);
      window.removeEventListener("pointercancel", h.cancel);
      winHandlersRef.current = null;
    }
    const d = dragRef.current;
    pendingRef.current = null;
    posRef.current = null;
    scrollParentRef.current = null;
    if (!d) return;
    const el = cardEls.current.get(d.key);
    if (el) {
      el.style.left = "";
      el.style.top = "";
    }
    setDragBoth(null);
    if (persist) {
      const list = orderRef.current ?? namesRef.current;
      if (list.join("\n") !== namesRef.current.join("\n")) persistRef.current(list);
    }
  }

  function onHandlePointerDown(e: ReactPointerEvent<HTMLElement>, key: string) {
    if (e.button !== 0) return;
    const card = e.currentTarget.closest<HTMLElement>("[data-drag-card]");
    if (!card) return;
    e.preventDefault();
    const rect = card.getBoundingClientRect();
    pendingRef.current = {
      key,
      startX: e.clientX,
      startY: e.clientY,
      rect,
      grabDX: e.clientX - rect.left,
      grabDY: e.clientY - rect.top,
    };
    posRef.current = { x: e.clientX, y: e.clientY };
    const move = (ev: PointerEvent) => {
      posRef.current = { x: ev.clientX, y: ev.clientY };
      schedule();
    };
    const up = () => endDrag(true);
    const cancel = () => {
      endDrag(false);
      applyOrder(null);
    };
    winHandlersRef.current = { move, up, cancel };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* 部分浏览器对刚渲染的元素可能拒绝 capture，忽略 */
    }
    schedule();
  }

  // 组件卸载时兜底清理
  useEffect(
    () => () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      const h = winHandlersRef.current;
      if (h) {
        window.removeEventListener("pointermove", h.move);
        window.removeEventListener("pointerup", h.up);
        window.removeEventListener("pointercancel", h.cancel);
        winHandlersRef.current = null;
      }
    },
    [],
  );

  // 其余卡片让位时的位移动画（FLIP）
  useLayoutEffect(() => {
    if (!drag) {
      prevRectsRef.current = null;
      return;
    }
    const map = new Map<string, DOMRect>();
    listRef.current
      ?.querySelectorAll<HTMLElement>("[data-drag-card]")
      .forEach((el) => {
        const k = el.getAttribute("data-key");
        if (k) map.set(k, el.getBoundingClientRect());
      });
    const prev = prevRectsRef.current;
    if (prev) {
      for (const [k, old] of prev) {
        if (k === drag.key) continue;
        const now = map.get(k);
        if (!now) continue;
        const dy = old.top - now.top;
        const dx = old.left - now.left;
        const el = listRef.current?.querySelector<HTMLElement>(
          `[data-key="${CSS.escape(k)}"]`,
        );
        if ((dx || dy) && el) {
          el.animate(
            [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "translate(0, 0)" }],
            { duration: 180, easing: "ease-out" },
          );
        }
      }
    }
    prevRectsRef.current = map;
  }, [order, drag]);

  const setCardEl = (key: string) => (el: HTMLElement | null) => {
    if (el) cardEls.current.set(key, el);
    else cardEls.current.delete(key);
  };

  return {
    listRef,
    ordered,
    drag,
    width: drag?.width,
    height: drag?.height,
    isActive: (key: string) => drag?.key === key,
    setCardEl,
    onHandlePointerDown,
  };
}
