"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

/**
 * 三栏宽度契约（对齐 WorkBuddy 逆向结果）：
 * 左栏像素语义——280 起步可拖 240~360，拖到 <120 吸附收起为 48px 窄条、>150 吸附展开（侧栏清单固定宽是行业惯例）；
 * 中/右栏按比例分配——对话区以「占左栏以外灵活区的比例」持久化，窗口缩放或拖去别的屏幕后比例保持，
 * 渲染时按当前灵活区重推像素宽（极小窗口有 280px 兜底，比例让位可用性）。
 */
export const SESSIONS_W = { expanded: 280, min: 240, max: 360, collapse: 120, expand: 150, collapsed: 48 };
export const CHAT_RATIO = { default: 0.42, min: 0.2, max: 0.75, floorPx: 320 };

const LAYOUT_KEY = "statement-workbench-layout";

const clampWidth = (w: number, min: number, max: number) => Math.round(Math.min(max, Math.max(min, w)));
const clampRatio = (r: number) => Math.min(CHAT_RATIO.max, Math.max(CHAT_RATIO.min, r));

/** 三栏宽度：左栏拖拽 + 吸附收起；对话区比例持久化。写盘跳过挂载首跑，防 StrictMode 重放覆盖 */
export function usePaneLayout() {
  // 初始一律默认值（SSR 安全，避免 hydration style 错位），挂载后 paint 前再测量并恢复上次布局
  const [sessionsWidth, setSessionsWidth] = useState(SESSIONS_W.expanded);
  const [sessionsCollapsed, setSessionsCollapsed] = useState(false);
  /** 对话区占灵活区（工作台 - 左栏）的比例：单一持久化事实，像素宽由它按当前容器推导 */
  const [chatRatio, setChatRatio] = useState(CHAT_RATIO.default);
  /** 工作台容器宽：ResizeObserver 跟踪，缩放窗口/换屏时按比例重推 */
  const [workW, setWorkW] = useState(0);
  const workbenchRef = useRef<HTMLDivElement>(null);

  const sessionsPx = sessionsCollapsed ? SESSIONS_W.collapsed : sessionsWidth;
  const chatWidth = useMemo(
    () =>
      workW > 0
        ? Math.max(CHAT_RATIO.floorPx, Math.round(chatRatio * (workW - sessionsPx)))
        : Math.round(CHAT_RATIO.default * (1280 - SESSIONS_W.expanded)),
    [workW, sessionsPx, chatRatio],
  );

  /** 拖拽中的栏（宽度由 DOM 直改跟手，松手一次性提交 state，绕过逐帧 React 渲染） */
  const [resizing, setResizing] = useState<"" | "sessions" | "chat">("");
  /** 吸附动画进行中：渲染层给容器对应的 transition 时长，动画结束后回 0ms 跟手 */
  const [snapAnim, setSnapAnim] = useState<"" | "collapse" | "expand">("");
  const dragRef = useRef<{
    mode: "sessions" | "chat";
    startX: number;
    startWidth: number;
    fromCollapsed: boolean;
    lastW: number;
    /** chat 拖拽起手的灵活区宽：比例换算与拖拽边界都用它 */
    flex: number;
  } | null>(null);
  const sessionsCollapsedRef = useRef(sessionsCollapsed);
  const sessionsBoxRef = useRef<HTMLDivElement>(null);
  const chatBoxRef = useRef<HTMLDivElement>(null);
  const snapTimerRef = useRef(0);
  /** 持久化 effect 的首跑守卫 */
  const layoutHydratedRef = useRef(false);

  /** 灵活区实宽（工作台 - 左栏），以 DOM 为准：拖拽提交与旧像素迁移共用同一口径 */
  const flexNow = () => {
    const w = workbenchRef.current?.getBoundingClientRect().width ?? 0;
    const s = sessionsBoxRef.current?.getBoundingClientRect().width ?? sessionsPx;
    return Math.max(1, w - s);
  };

  useLayoutEffect(() => {
    // paint 前测量容器并恢复上次布局（无跳变）；持久化 effect 首跑跳过，避免把默认值抢先写盘
    const wbW = workbenchRef.current?.getBoundingClientRect().width ?? 0;
    if (wbW > 0) setWorkW(wbW);
    try {
      const v = JSON.parse(localStorage.getItem(LAYOUT_KEY) || "{}");
      if (typeof v.sessions === "number" && v.sessions >= SESSIONS_W.min && v.sessions <= SESSIONS_W.max) {
        setSessionsWidth(v.sessions);
      }
      if (v.sessionsCollapsed === true) setSessionsCollapsed(true);
      if (typeof v.chat === "number" && v.chat > 0) {
        // 旧格式存像素（>1）：按当前灵活区折算成比例迁移；新格式即比例
        const s =
          v.sessionsCollapsed === true
            ? SESSIONS_W.collapsed
            : typeof v.sessions === "number"
              ? v.sessions
              : SESSIONS_W.expanded;
        setChatRatio(clampRatio(v.chat > 1 ? v.chat / Math.max(1, wbW - s) : v.chat));
      }
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 容器尺寸跟踪：缩放窗口、拖去另一块屏、侧栏收展都从这里重推对话区像素宽
  useEffect(() => {
    const el = workbenchRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const w = el.getBoundingClientRect().width;
      setWorkW((cur) => (Math.abs(cur - w) < 1 ? cur : w));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    sessionsCollapsedRef.current = sessionsCollapsed;
    // 首跑只标记（恢复由上面的 layoutEffect 完成），防止 StrictMode 重放用未 flush 的默认值覆盖 localStorage
    if (!layoutHydratedRef.current) {
      layoutHydratedRef.current = true;
      return;
    }
    localStorage.setItem(
      LAYOUT_KEY,
      JSON.stringify({ sessions: sessionsWidth, chat: chatRatio, sessionsCollapsed }),
    );
  }, [sessionsWidth, chatRatio, sessionsCollapsed]);

  // 拖拽中挂全局指针监听（对齐 WorkBuddy 的 document 手法）；body 加 class 禁选中
  useEffect(() => {
    if (!resizing) return;
    document.body.classList.add("col-resizing");
    const armSnapAnim = (kind: "collapse" | "expand") => {
      setSnapAnim(kind);
      clearTimeout(snapTimerRef.current);
      snapTimerRef.current = window.setTimeout(() => setSnapAnim(""), kind === "collapse" ? 300 : 180);
    };
    const move = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const raw = d.startWidth + (e.clientX - d.startX);
      if (d.mode === "chat") {
        const flex = d.flex || flexNow();
        d.lastW = clampWidth(raw, Math.max(CHAT_RATIO.floorPx, CHAT_RATIO.min * flex), CHAT_RATIO.max * flex);
        const el = chatBoxRef.current;
        if (el) el.style.width = d.lastW + "px";
        return;
      }
      const el = sessionsBoxRef.current;
      // 左栏：收起态下拖过 expand 阈值 → 吸附展开（短过渡后回跟手）
      if (sessionsCollapsedRef.current || d.fromCollapsed) {
        if (raw > SESSIONS_W.expand) {
          sessionsCollapsedRef.current = false;
          d.fromCollapsed = false;
          d.lastW = clampWidth(raw, SESSIONS_W.min, SESSIONS_W.max);
          setSessionsCollapsed(false);
          armSnapAnim("expand");
          if (el) {
            el.style.transitionDuration = "150ms";
            el.style.width = d.lastW + "px";
          }
        }
        return;
      }
      // 全程跟手：48 ~ 360 不设卡点
      d.lastW = clampWidth(raw, SESSIONS_W.collapsed, SESSIONS_W.max);
      if (el) {
        el.style.transitionDuration = "0ms";
        el.style.width = d.lastW + "px";
      }
      // 越过收起阈值：鼠标交出控制权，走一条平滑收进曲线到窄条
      if (raw < SESSIONS_W.collapse) {
        sessionsCollapsedRef.current = true;
        setSessionsCollapsed(true);
        armSnapAnim("collapse");
        if (el) {
          el.style.transitionDuration = "260ms";
          el.style.width = SESSIONS_W.collapsed + "px";
        }
      }
    };
    const up = () => {
      const d = dragRef.current;
      if (d) {
        if (d.mode === "chat") {
          setChatRatio(clampRatio(d.lastW / (d.flex || flexNow())));
        } else {
          setSessionsCollapsed(sessionsCollapsedRef.current);
          // 半开回弹：停在收进阈值与最小展开宽度之间时，平滑弹回最小宽度
          if (!sessionsCollapsedRef.current && d.lastW < SESSIONS_W.min) {
            d.lastW = SESSIONS_W.min;
            setSessionsWidth(SESSIONS_W.min);
          } else {
            setSessionsWidth(clampWidth(d.lastW, SESSIONS_W.min, SESSIONS_W.max));
          }
        }
      }
      dragRef.current = null;
      clearTimeout(snapTimerRef.current);
      setSnapAnim("");
      setResizing("");
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => {
      document.body.classList.remove("col-resizing");
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resizing]);

  const startDrag = (mode: "sessions" | "chat") => (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startWidth = mode === "sessions" ? (sessionsCollapsed ? SESSIONS_W.collapsed : sessionsWidth) : chatWidth;
    dragRef.current = {
      mode,
      startX: e.clientX,
      startWidth,
      fromCollapsed: mode === "sessions" ? sessionsCollapsed : false,
      lastW: startWidth,
      flex: mode === "chat" ? flexNow() : 0,
    };
    setResizing(mode);
  };

  return {
    sessionsWidth,
    sessionsCollapsed,
    setSessionsCollapsed,
    chatWidth,
    resizing,
    snapAnim,
    dragRef,
    workbenchRef,
    sessionsBoxRef,
    chatBoxRef,
    startDrag,
  };
}
