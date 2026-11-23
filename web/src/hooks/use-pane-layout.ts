"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

/**
 * 三栏宽度契约：三栏全部按百分比——左栏存「占工作台宽」的比例、中区存「占左栏以外灵活区」的比例、右栏吃剩余，
 * 窗口缩放或拖去别的屏幕后比例都保持，渲染时按当前容器重推像素宽（对话 320px 兜底随窄工作台按比例缩，不让它吃掉正文区）。
 * 左栏比例边界按 1280px 兜底工作台宽标定（默认 280 ≈ 21.9%，可拖 240~360 ≈ 18.75%~28.125%）；
 * 收起窄条 48px 与拖拽吸附阈值 120/150 是交互量保持像素：拖到 <120 吸附收起为窄条、>150 吸附展开。
 * 窄工作台（<900px，手机横屏/分屏）自动把左栏收成窄条，回宽屏自动弹回；用户手动收展的态不被覆盖。
 * opts.rightDrag（课程工作台契约）：右栏也参与拖拽——中栏转 flex-1 吃剩余，chatRatio 语义改为右栏占灵活区的比例
 * （无 320 兜底：拖拽要能一路拖到吸附收起，下限由比例 min 收口），拖拽镜像（往左拉=变宽），
 * 同款 <120 吸附收起 / >150 吸附展开动效；默认比例与左栏比例可用 opts 覆盖。
 */
export const SESSIONS_RATIO = { default: 280 / 1280, min: 240 / 1280, max: 360 / 1280 };
/** 左栏交互量（像素）：吸附收起阈值 / 吸附展开阈值 / 收起窄条宽 */
export const SESSIONS_W = { collapse: 120, expand: 150, collapsed: 48 };
export const CHAT_RATIO = { default: 0.42, min: 0.2, max: 0.75, floorPx: 320 };
/** 左栏比例标定与未测得容器宽时的兜底工作台宽 */
const FALLBACK_WORK_W = 1280;
/** 对话兜底在窄工作台的缩放系数：flex×0.45 达到 320 后回到固定兜底 */
const CHAT_FLEX_FLOOR = 0.45;
/** 左栏自动收起的工作台宽度阈值 */
const AUTO_COLLAPSE_W = 900;

const clampWidth = (w: number, min: number, max: number) => Math.round(Math.min(max, Math.max(min, w)));
const clampRatio = (r: number) => Math.min(CHAT_RATIO.max, Math.max(CHAT_RATIO.min, r));
const clampSessionsRatio = (r: number) => Math.min(SESSIONS_RATIO.max, Math.max(SESSIONS_RATIO.min, r));

/**
 * 三栏宽度：左/中区比例持久化。写盘跳过挂载首跑，防 StrictMode 重放覆盖。
 * storageKey 区分多个工作台各自记忆；defaultRatio 是该工作台首次使用的中区占比（对话流 0.42，工作区可放宽）；
 * reservePx 是右栏最小宽的硬预留（如课件阅读器 min-w），中区按比例算出的宽不得超过灵活区减它，否则右栏被挤出工作台。
 */
export function usePaneLayout(
  storageKey = "statement-workbench-layout",
  defaultRatio = CHAT_RATIO.default,
  reservePx = 0,
  opts?: { rightDrag?: boolean; defaultSessionsRatio?: number },
) {
  const rightDrag = opts?.rightDrag ?? false;
  const defaultSessionsRatio = opts?.defaultSessionsRatio ?? SESSIONS_RATIO.default;
  // 初始一律默认值（SSR 安全，避免 hydration style 错位），挂载后 paint 前再测量并恢复上次布局
  const [sessionsRatio, setSessionsRatio] = useState(defaultSessionsRatio);
  const [sessionsCollapsed, setSessionsCollapsed] = useState(false);
  /** 中区占灵活区（工作台 - 左栏）的比例：单一持久化事实，像素宽由它按当前容器推导；rightDrag 下为右栏占比 */
  const [chatRatio, setChatRatio] = useState(defaultRatio);
  /** rightDrag 下的右栏收起态（=对话面板开合）；writer 中栏不收起，恒为 false */
  const [chatCollapsed, setChatCollapsed] = useState(false);
  /** 工作台容器宽：ResizeObserver 跟踪，缩放窗口/换屏时按比例重推 */
  const [workW, setWorkW] = useState(0);
  const workbenchRef = useRef<HTMLDivElement>(null);

  const sessionsPx = sessionsCollapsed ? SESSIONS_W.collapsed : Math.round(sessionsRatio * (workW > 0 ? workW : FALLBACK_WORK_W));
  /** 中区可分宽度 = 工作台 − 左栏（右栏吃剩余，同文书工作台契约） */
  const flexOf = (workbenchW: number, sessionsW: number) => Math.max(1, workbenchW - sessionsW);
  /** 对话兜底：宽工作台 320px 固定，窄工作台按比例缩（否则兜底+左栏吃满灵活区，正文区只剩一条缝） */
  const chatFloor = (flex: number) => Math.min(CHAT_RATIO.floorPx, Math.round(flex * CHAT_FLEX_FLOOR));
  const chatWidth = useMemo(
    () => {
      const flex = flexOf(workW > 0 ? workW : FALLBACK_WORK_W, sessionsPx);
      // rightDrag：拖拽要能一路拖到吸附收起，不设 320 兜底（下限由比例 min 在提交时收口）
      const want = rightDrag ? Math.round(chatRatio * flex) : Math.max(chatFloor(flex), Math.round(chatRatio * flex));
      // 右栏硬预留：中区宽压到灵活区减预留，宁可中区变窄也不把右栏挤出工作台
      return reservePx > 0 ? Math.max(0, Math.min(want, flex - reservePx)) : want;
    },
    [workW, sessionsPx, chatRatio, reservePx, rightDrag],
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
  const chatCollapsedRef = useRef(chatCollapsed);
  const sessionsBoxRef = useRef<HTMLDivElement>(null);
  const chatBoxRef = useRef<HTMLDivElement>(null);
  const snapTimerRef = useRef(0);
  /** 持久化 effect 的首跑守卫 */
  const layoutHydratedRef = useRef(false);
  /** 窄屏自动收起标记：只标记自动行为，回宽屏时弹回；用户手动收展的不动 */
  const autoCollapsedRef = useRef(false);
  const applyAutoCollapse = (w: number) => {
    if (w <= 0) return;
    if (w < AUTO_COLLAPSE_W) {
      if (!sessionsCollapsedRef.current) {
        autoCollapsedRef.current = true;
        sessionsCollapsedRef.current = true;
        setSessionsCollapsed(true);
      }
    } else if (autoCollapsedRef.current && sessionsCollapsedRef.current) {
      autoCollapsedRef.current = false;
      sessionsCollapsedRef.current = false;
      setSessionsCollapsed(false);
    }
  };

  /** 拖拽提交用实时容器宽：以 DOM 为准，左栏比例换算与边界共用同一口径 */
  const workNow = () => workbenchRef.current?.getBoundingClientRect().width || workW || FALLBACK_WORK_W;
  /** 左栏比例边界折算成当前容器宽下的像素边界（拖拽全程物理跟手，边界只在提交时收口） */
  const sessionsMinPx = () => Math.round(SESSIONS_RATIO.min * workNow());
  const sessionsMaxPx = () => Math.round(SESSIONS_RATIO.max * workNow());
  /** 中区可分宽（工作台 - 左栏 - 右栏预留），以 DOM 为准：拖拽提交的比例换算口径 */
  const flexNow = () => {
    const w = workbenchRef.current?.getBoundingClientRect().width ?? 0;
    const s = sessionsBoxRef.current?.getBoundingClientRect().width ?? sessionsPx;
    return flexOf(w, s);
  };

  useLayoutEffect(() => {
    // paint 前测量容器并恢复上次布局（无跳变）；持久化 effect 首跑跳过，避免把默认值抢先写盘
    const wbW = workbenchRef.current?.getBoundingClientRect().width ?? 0;
    if (wbW > 0) setWorkW(wbW);
    applyAutoCollapse(wbW);
    try {
      const v = JSON.parse(localStorage.getItem(storageKey) || "{}");
      if (v.sessionsCollapsed === true) setSessionsCollapsed(true);
      if (rightDrag && v.chatCollapsed === true) setChatCollapsed(true);
      if (typeof v.sessions === "number" && v.sessions > 0 && wbW > 0) {
        // 旧格式存像素（>1）：按当前工作台宽忠实折算成比例、不做边界收口（避免迁移当天左栏跳宽）；
        // 新格式即比例，收进比例边界
        setSessionsRatio(v.sessions > 1 ? v.sessions / wbW : clampSessionsRatio(v.sessions));
      }
      if (typeof v.chat === "number" && v.chat > 0 && wbW > 0) {
        // 旧格式存像素（>1）：按当前可分宽折算成比例迁移；新格式即比例
        const s =
          v.sessionsCollapsed === true
            ? SESSIONS_W.collapsed
            : typeof v.sessions === "number"
              ? Math.round(v.sessions > 1 ? v.sessions : v.sessions * wbW)
              : Math.round(defaultSessionsRatio * wbW);
        setChatRatio(clampRatio(v.chat > 1 ? v.chat / flexOf(wbW, s) : v.chat));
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
      applyAutoCollapse(w);
      setWorkW((cur) => (Math.abs(cur - w) < 1 ? cur : w));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    sessionsCollapsedRef.current = sessionsCollapsed;
    chatCollapsedRef.current = chatCollapsed;
    // 首跑只标记（恢复由上面的 layoutEffect 完成），防止 StrictMode 重放用未 flush 的默认值覆盖 localStorage
    if (!layoutHydratedRef.current) {
      layoutHydratedRef.current = true;
      return;
    }
    localStorage.setItem(
      storageKey,
      JSON.stringify({ sessions: sessionsRatio, chat: chatRatio, sessionsCollapsed, chatCollapsed }),
    );
  }, [sessionsRatio, chatRatio, sessionsCollapsed, chatCollapsed, storageKey]);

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
        if (rightDrag) {
          // 右栏镜像：往左拉=变宽；同款 <120 吸附收起 / >150 吸附展开
          const rawR = d.startWidth - (e.clientX - d.startX);
          const flex = d.flex || flexNow();
          const upper = reservePx > 0 ? flex - reservePx : CHAT_RATIO.max * flex;
          const el = chatBoxRef.current;
          if (chatCollapsedRef.current || d.fromCollapsed) {
            if (rawR > SESSIONS_W.expand) {
              chatCollapsedRef.current = false;
              d.fromCollapsed = false;
              d.lastW = clampWidth(rawR, Math.round(CHAT_RATIO.min * flex), Math.max(0, upper));
              setChatCollapsed(false);
              armSnapAnim("expand");
              if (el) {
                el.style.transitionDuration = "150ms";
                el.style.width = d.lastW + "px";
              }
            }
            return;
          }
          d.lastW = clampWidth(rawR, SESSIONS_W.collapsed, Math.max(0, upper));
          if (el) {
            el.style.transitionDuration = "0ms";
            el.style.width = d.lastW + "px";
          }
          if (rawR < SESSIONS_W.collapse) {
            chatCollapsedRef.current = true;
            setChatCollapsed(true);
            armSnapAnim("collapse");
            if (el) {
              el.style.transitionDuration = "260ms";
              el.style.width = SESSIONS_W.collapsed + "px";
            }
          }
          return;
        }
        const flex = d.flex || flexNow();
        const upper = reservePx > 0 ? flex - reservePx : CHAT_RATIO.max * flex;
        const lower = Math.min(Math.max(chatFloor(flex), CHAT_RATIO.min * flex), Math.max(0, upper));
        d.lastW = clampWidth(raw, lower, Math.max(0, upper));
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
          d.lastW = clampWidth(raw, sessionsMinPx(), sessionsMaxPx());
          setSessionsCollapsed(false);
          armSnapAnim("expand");
          if (el) {
            el.style.transitionDuration = "150ms";
            el.style.width = d.lastW + "px";
          }
        }
        return;
      }
      // 全程跟手：收起窄条 ~ 比例上限不设卡点
      d.lastW = clampWidth(raw, SESSIONS_W.collapsed, sessionsMaxPx());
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
          // rightDrag：收起态松手不动，保留上次展开比例；半开态由比例下限收口弹回
          if (!rightDrag || !chatCollapsedRef.current) {
            setChatRatio(clampRatio(d.lastW / (d.flex || flexNow())));
          }
        } else {
          setSessionsCollapsed(sessionsCollapsedRef.current);
          // 停在收进阈值与比例下限之间的半开态，提交时由比例下限收口弹回；收起态不动，保留上次展开比例
          if (!sessionsCollapsedRef.current) {
            setSessionsRatio(clampSessionsRatio(d.lastW / workNow()));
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
    const startWidth =
      mode === "sessions"
        ? sessionsCollapsed
          ? SESSIONS_W.collapsed
          : sessionsPx
        : rightDrag && chatCollapsed
          ? SESSIONS_W.collapsed
          : chatWidth;
    dragRef.current = {
      mode,
      startX: e.clientX,
      startWidth,
      fromCollapsed: mode === "sessions" ? sessionsCollapsed : rightDrag ? chatCollapsed : false,
      lastW: startWidth,
      flex: mode === "chat" ? flexNow() : 0,
    };
    setResizing(mode);
  };

  return {
    /** 左栏当前像素宽（收起=窄条；展开=比例×容器宽），渲染与拖拽起手共用 */
    sessionsPx,
    sessionsCollapsed,
    setSessionsCollapsed,
    /** rightDrag 模式的右栏：当前像素宽与收起态（writer 中栏恒展开） */
    chatWidth,
    chatCollapsed,
    setChatCollapsed,
    resizing,
    snapAnim,
    dragRef,
    workbenchRef,
    sessionsBoxRef,
    chatBoxRef,
    startDrag,
  };
}
