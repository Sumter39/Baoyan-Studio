"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

import { putSetting } from "@/lib/synced-storage";
import { serializePaneLayout, type PaneLayoutSnapshot } from "@/lib/pane-layout-cookie";

/**
 * 三栏宽度契约：三栏全部按百分比——左栏存「占工作台宽」的比例、中区存「占左栏以外灵活区」的比例、右栏吃剩余，
 * 窗口缩放或拖去别的屏幕后比例都保持，渲染时按当前容器重推像素宽（对话 320px 兜底随窄工作台按比例缩，不让它吃掉正文区）。
 * 左栏默认 280 ≈ 21.9%（1280px 标定），松手拖到哪停哪（下限即收起阈值折算成比例），上限按板块 maxRatio 顶住不准再拖；
 * 拖拽全程跟手、无中途吸附：宽度越过收起阈值栏内容切为收起图标、越过展开阈值切回面板（两阈值间保持当前内容防抖），
 * 松手才吸附——收起态内容收回窄条、展开态按当前宽度提交；两阈值是板块参数（面板内容最小可读宽决定，见 opts.sessions），后者大于前者防抖，收起窄条 48px 不变。
 * 窄工作台（<900px，手机横屏/分屏）自动把左栏收成窄条，回宽屏自动弹回；用户手动收展的态不被覆盖。
 * opts.rightDrag（课程工作台契约）：右栏也参与拖拽——中栏转 flex-1 吃剩余，chatRatio 语义改为右栏占灵活区的比例
 * （无 320 兜底：下限即收起阈值），拖拽镜像（往左拉=变宽），同款阈值切内容 + 松手吸附逻辑；默认比例与左栏阈值可用 opts 覆盖。
 */
export const SESSIONS_RATIO = { default: 280 / 1280, max: 0.3 };
/** 左栏阈值板块默认（writer 会话列表：标题+日期低于 180px 不可读，210px 才重新展开） */
const SESSIONS_LIMITS = { collapsePx: 180, expandPx: 210, maxRatio: SESSIONS_RATIO.max };
/** 左栏交互量（像素）：收起窄条宽（阈值/上限见 opts.sessions，按板块覆盖） */
export const SESSIONS_W = { collapsed: 48 };
export const CHAT_RATIO = { default: 0.42, min: 0.2, max: 0.7, floorPx: 320 };
/** 左栏比例标定与未测得容器宽时的兜底工作台宽 */
const FALLBACK_WORK_W = 1280;
/** 对话兜底在窄工作台的缩放系数：flex×0.45 达到 320 后回到固定兜底 */
const CHAT_FLEX_FLOOR = 0.45;
/** 左栏自动收起的工作台宽度阈值 */
const AUTO_COLLAPSE_W = 900;

const clampWidth = (w: number, min: number, max: number) => Math.round(Math.min(max, Math.max(min, w)));
/** 中区比例上限 = 拖拽上限；下限 = 收起阈值折算（松手拖到哪停哪，不回弹） */
const clampChatRatio = (r: number, flex: number, collapsePx: number) =>
  Math.min(CHAT_RATIO.max, Math.max(collapsePx / flex, r));
/** 左栏比例上限 = 板块 maxRatio；下限 = 收起阈值折算（松手拖到哪停哪，不回弹） */
const clampSessionsRatio = (r: number, basis: number, collapsePx: number, maxRatio: number) =>
  Math.min(maxRatio, Math.max(collapsePx / basis, r));

/**
 * 三栏宽度：左/中区比例持久化。写盘跳过挂载首跑，防 StrictMode 重放覆盖。
 * storageKey 区分多个工作台各自记忆；defaultRatio 是该工作台首次使用的中区占比（对话流 0.42，工作区可放宽）；
 * reservePx 是右栏最小宽的硬预留（如课件阅读器 min-w），中区按比例算出的宽不得超过灵活区减它，否则右栏被挤出工作台。
 */
/** 全部工作台共用一份布局记忆：在哪边拖拽，另一边同步生效（用户 2026-11-26 裁定全面共享） */
export const SHARED_LAYOUT_KEY = "statement-workbench-layout";

export function usePaneLayout(
  storageKey: string = SHARED_LAYOUT_KEY,
  defaultRatio = CHAT_RATIO.default,
  reservePx = 0,
  opts?: {
    rightDrag?: boolean;
    defaultSessionsRatio?: number;
    /** 左栏阈值按板块调优：collapsePx=内容最小可读宽（低于则栏内容切为收起图标），expandPx=展开内容切换阈值（超过即切出面板、松手保留，须大于 collapsePx 防抖），maxRatio=拖宽上限占工作台比 */
    sessions?: { collapsePx?: number; expandPx?: number; maxRatio?: number };
    /** SSR 首帧直出上次布局的 cookie 快照（服务端 page 读 cookie 传入）：比例 + 写入时像素口径；无则用默认值 */
    initial?: PaneLayoutSnapshot;
  },
) {
  const rightDrag = opts?.rightDrag ?? false;
  const defaultSessionsRatio = opts?.defaultSessionsRatio ?? SESSIONS_RATIO.default;
  const collapsePx = opts?.sessions?.collapsePx ?? SESSIONS_LIMITS.collapsePx;
  const expandPx = opts?.sessions?.expandPx ?? SESSIONS_LIMITS.expandPx;
  const sessionsMaxRatio = opts?.sessions?.maxRatio ?? SESSIONS_LIMITS.maxRatio;
  // 初始值：有 cookie 快照（服务端读传入）用快照直出上次布局，否则用默认值（SSR 安全）；
  // 挂载后 paint 前 useLayoutEffect 仍按 localStorage 恢复（与 cookie 同 effect 双写，日常两者一致）
  const initial = opts?.initial;
  const [sessionsRatio, setSessionsRatio] = useState(initial && initial.sessions > 0 ? initial.sessions : defaultSessionsRatio);
  const [sessionsCollapsed, setSessionsCollapsed] = useState(initial?.sessionsCollapsed === true);
  /** 中区占灵活区（工作台 - 左栏）的比例：单一持久化事实，像素宽由它按当前容器推导；rightDrag 下为右栏占比 */
  const [chatRatio, setChatRatio] = useState(initial && initial.chat > 0 ? initial.chat : defaultRatio);
  /** rightDrag 下的右栏收起态（=对话面板开合）；writer 中栏不收起，恒为 false */
  const [chatCollapsed, setChatCollapsed] = useState(initial?.chatCollapsed === true);
  /** 工作台容器宽：ResizeObserver 跟踪，缩放窗口/换屏时按比例重推 */
  const [workW, setWorkW] = useState(0);
  // 渲染口径的实时镜像（下方 effect 同步）：拖拽提交时读它，保证与渲染层同一组数
  const workWRef = useRef(0);
  const sessionsPxRef = useRef(0);
  const workbenchRef = useRef<HTMLDivElement>(null);

  // 未测得容器宽（SSR / hydrate 首渲）时用 cookie 像素快照直出上次布局；无快照回退比例×基准宽
  const sessionsPx = sessionsCollapsed
    ? SESSIONS_W.collapsed
    : workW > 0
      ? Math.round(sessionsRatio * workW)
      : initial && initial.sessionsPx > 0
        ? initial.sessionsPx
        : Math.round(sessionsRatio * FALLBACK_WORK_W);
  /** 中区可分宽度 = 工作台 − 左栏（右栏吃剩余，同文书工作台契约） */
  const flexOf = (workbenchW: number, sessionsW: number) => Math.max(1, workbenchW - sessionsW);
  /** 对话兜底：宽工作台 320px 固定，窄工作台按比例缩（否则兜底+左栏吃满灵活区，正文区只剩一条缝） */
  const chatFloor = (flex: number) => Math.min(CHAT_RATIO.floorPx, Math.round(flex * CHAT_FLEX_FLOOR));
  /** 中区像素宽的唯一定义：渲染、左栏拖拽的实时预览、松手提交共用同一口径，保证逐像素一致不跳 */
  const chatWidthFor = (workbenchW: number, sessionsW: number) => {
    const flex = flexOf(workbenchW, sessionsW);
    // rightDrag：拖拽要能一路拖到吸附收起，不设 320 兜底（下限即收起阈值）
    const want = rightDrag ? Math.round(chatRatio * flex) : Math.max(chatFloor(flex), Math.round(chatRatio * flex));
    // 右栏硬预留：中区宽压到灵活区减预留，宁可中区变窄也不把右栏挤出工作台
    return reservePx > 0 ? Math.max(0, Math.min(want, flex - reservePx)) : want;
  };
  const chatWidth = useMemo(() => {
    if (workW <= 0 && initial && initial.chatPx > 0) return initial.chatPx;
    return chatWidthFor(workW > 0 ? workW : FALLBACK_WORK_W, sessionsPx);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workW, sessionsPx, chatRatio, reservePx, rightDrag]);

  /** 拖拽中的栏（宽度由 DOM 直改跟手，松手一次性提交 state，绕过逐帧 React 渲染） */
  const [resizing, setResizing] = useState<"" | "sessions" | "chat">("");
  const dragRef = useRef<{
    mode: "sessions" | "chat";
    startX: number;
    startWidth: number;
    lastW: number;
    /** chat 拖拽起手的灵活区宽：比例换算与拖拽边界都用它 */
    flex: number;
    /** sessions 拖拽期间中区的实时预览宽：渲染层用它跟 DOM 保持一致，松手零跳变 */
    chatW?: number;
  } | null>(null);
  const sessionsCollapsedRef = useRef(sessionsCollapsed);
  const chatCollapsedRef = useRef(chatCollapsed);
  const sessionsBoxRef = useRef<HTMLDivElement>(null);
  const chatBoxRef = useRef<HTMLDivElement>(null);
  /** 持久化 effect 的首跑守卫 */
  const layoutHydratedRef = useRef(false);
  /** 挂载稳定期（恢复记忆 / 自动收起 / ResizeObserver 首回调都在这一窗口）：true 前栏宽调整不播过渡动画，
   *  否则切课 / 刷新挂载时栏宽会从首帧值带 200ms 动画滑到目标值（「从原先的位置再滚过去一次」） */
  const [layoutStable, setLayoutStable] = useState(false);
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
  const sessionsMaxPx = () => Math.round(sessionsMaxRatio * workNow());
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
      // chatCollapsed 两边都保留（courses 右栏对话可收起，writer 中区恒展开只是不应用）：
      // 否则 courses 收起对话后路过 writer，收起态会被 writer 的持久化冲回 false
      if (v.chatCollapsed === true) setChatCollapsed(true);
      if (typeof v.sessions === "number" && v.sessions > 0 && wbW > 0) {
        // 旧格式存像素（>1）：按当前工作台宽忠实折算成比例、不做边界收口（避免迁移当天左栏跳宽）；
        // 新格式即比例，收进比例边界（下限=收起阈值折算，窄栏宽度可跨刷新保留）
        setSessionsRatio(v.sessions > 1 ? v.sessions / wbW : clampSessionsRatio(v.sessions, wbW, collapsePx, sessionsMaxRatio));
      }
      if (typeof v.chat === "number" && v.chat > 0 && wbW > 0) {
        // 旧格式存像素（>1）：按当前可分宽折算成比例迁移；新格式即比例
        const s =
          v.sessionsCollapsed === true
            ? SESSIONS_W.collapsed
            : typeof v.sessions === "number"
              ? Math.round(v.sessions > 1 ? v.sessions : v.sessions * wbW)
              : Math.round(defaultSessionsRatio * wbW);
        setChatRatio(clampChatRatio(v.chat > 1 ? v.chat / flexOf(wbW, s) : v.chat, flexOf(wbW, s), collapsePx));
      }
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 挂载稳定窗口：300ms 内的宽度调整（auto-collapse、恢复修正）全部瞬变
  useEffect(() => {
    const timer = window.setTimeout(() => setLayoutStable(true), 300);
    return () => window.clearTimeout(timer);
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

  // 渲染口径镜像进 ref（每次渲染后同步）：拖拽提交时读它，保证与渲染层同一组数
  //（拖拽 effect 的闭包里 state 可能已过期；渲染期直接写 ref 会触发 react-hooks/refs）
  useEffect(() => {
    workWRef.current = workW;
    sessionsPxRef.current = sessionsPx;
  });

  useEffect(() => {
    sessionsCollapsedRef.current = sessionsCollapsed;
    chatCollapsedRef.current = chatCollapsed;
    // 首跑只标记（恢复由上面的 layoutEffect 完成），防止 StrictMode 重放用未 flush 的默认值覆盖 localStorage
    if (!layoutHydratedRef.current) {
      layoutHydratedRef.current = true;
      return;
    }
    putSetting(
      storageKey,
      JSON.stringify({ sessions: sessionsRatio, chat: chatRatio, sessionsCollapsed, chatCollapsed }),
    );
    // 设备级 cookie 快照（与 ls 同 effect 双写永不漂移）：SSR 读它首帧直出本次布局，消除刷新时「默认布局 → 记忆布局」跳变
    document.cookie = `${storageKey}=${encodeURIComponent(serializePaneLayout({ sessions: sessionsRatio, chat: chatRatio, sessionsCollapsed, chatCollapsed, sessionsPx, chatPx: chatWidth }))}; path=/; max-age=31536000; samesite=lax`;
  }, [sessionsRatio, chatRatio, sessionsCollapsed, chatCollapsed, sessionsPx, chatWidth, storageKey]);

  // 拖拽中挂全局指针监听（对齐 WorkBuddy 的 document 手法）；body 加 class 禁选中
  useEffect(() => {
    if (!resizing) return;
    document.body.classList.add("col-resizing");
    const move = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const raw = d.startWidth + (e.clientX - d.startX);
      if (d.mode === "chat") {
        if (rightDrag) {
          // 右栏镜像：往左拉=变宽；全程跟手无中途吸附，宽度越过阈值只切换面板内容，松手才吸附收起
          const rawR = d.startWidth - (e.clientX - d.startX);
          const flex = d.flex || flexNow();
          const upper = reservePx > 0 ? flex - reservePx : CHAT_RATIO.max * flex;
          const el = chatBoxRef.current;
          d.lastW = clampWidth(rawR, SESSIONS_W.collapsed, Math.max(0, upper));
          if (el) {
            el.style.transitionDuration = "0ms";
            el.style.width = d.lastW + "px";
          }
          if (d.lastW < collapsePx && !chatCollapsedRef.current) {
            chatCollapsedRef.current = true;
            setChatCollapsed(true);
          } else if (d.lastW > expandPx && chatCollapsedRef.current) {
            chatCollapsedRef.current = false;
            setChatCollapsed(false);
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
      // 左栏拖拽全程同步中区预览宽：中区按「提交后的左栏像素」实时重排，松手渲染与 DOM 逐像素一致（否则松手瞬间中区按比例跳一截）
      const syncChatPreview = (dur: string) => {
        const chatEl = chatBoxRef.current;
        if (!chatEl) return;
        const basis = workWRef.current > 0 ? workWRef.current : workNow();
        const sessCommit = sessionsCollapsedRef.current
          ? SESSIONS_W.collapsed
          : Math.round(clampSessionsRatio(d.lastW / basis, basis, collapsePx, sessionsMaxRatio) * basis);
        d.chatW = chatWidthFor(basis, sessCommit);
        chatEl.style.transitionDuration = dur;
        chatEl.style.width = d.chatW + "px";
      };
      // 全程跟手、无中途吸附：宽度越过阈值只切换栏内容（收起图标 ↔ 展开面板，两阈值间保持当前内容防抖），松手才吸附收起
      d.lastW = clampWidth(raw, SESSIONS_W.collapsed, sessionsMaxPx());
      if (el) {
        el.style.transitionDuration = "0ms";
        el.style.width = d.lastW + "px";
      }
      if (d.lastW < collapsePx && !sessionsCollapsedRef.current) {
        sessionsCollapsedRef.current = true;
        setSessionsCollapsed(true);
      } else if (d.lastW > expandPx && sessionsCollapsedRef.current) {
        sessionsCollapsedRef.current = false;
        setSessionsCollapsed(false);
      }
      syncChatPreview("0ms");
    };
    const up = () => {
      const d = dragRef.current;
      if (d) {
        // 提交口径与渲染口径统一（workW/sessionsPx 状态镜像，而非松手瞬间的 DOM 测量）：
        // 渲染层用同一组数推像素宽，松手后宽度与拖拽中的 DOM 宽度逐像素一致；
        // 若用 DOM 测量，左栏动画未结束时抓住另一条竖条会带入过期口径，松手后中区漂移
        const basis = workWRef.current > 0 ? workWRef.current : workNow();
        if (d.mode === "chat") {
          const flexC = flexOf(basis, sessionsPxRef.current);
          if (rightDrag && chatCollapsedRef.current) {
            // 松手吸附：拖拽结束时是收起态内容 → 吸附收回窄条（宽 200ms 过渡）
            if (chatBoxRef.current) chatBoxRef.current.style.width = SESSIONS_W.collapsed + "px";
            setChatCollapsed(true);
          } else {
            // 展开态松手拖到哪停哪（下限=收起阈值折算，不回弹）
            setChatRatio(clampChatRatio(d.lastW / flexC, flexC, collapsePx));
          }
        } else {
          // 松手吸附：拖拽结束时是收起态内容 → 吸附收回窄条；展开态内容 → 按当前宽度提交，拖到哪停哪
          if (sessionsCollapsedRef.current) {
            if (sessionsBoxRef.current) sessionsBoxRef.current.style.width = SESSIONS_W.collapsed + "px";
            setSessionsCollapsed(true);
          } else {
            setSessionsCollapsed(false);
            setSessionsRatio(clampSessionsRatio(d.lastW / basis, basis, collapsePx, sessionsMaxRatio));
          }
        }
      }
      dragRef.current = null;
      // 拖拽期间手写的内联过渡交还渲染层管理（拖拽写入的 0ms 不残留）
      if (sessionsBoxRef.current) sessionsBoxRef.current.style.transitionDuration = "";
      if (chatBoxRef.current) chatBoxRef.current.style.transitionDuration = "";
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
    // 起手以 DOM 实宽为准：上一次收起/展开/收口动画未走完就抓住把手时，state 宽与 DOM 实宽不一致，
    // 取 state 会在第一帧跳变到固定宽；从实宽续拖则无缝始终跟手
    const domW = (el: HTMLElement | null, fallback: number) => {
      const w = el?.getBoundingClientRect().width ?? 0;
      return w > 0 ? Math.round(w) : fallback;
    };
    const startWidth =
      mode === "sessions" ? domW(sessionsBoxRef.current, sessionsPx) : domW(chatBoxRef.current, chatWidth);
    dragRef.current = {
      mode,
      startX: e.clientX,
      startWidth,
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
    dragRef,
    workbenchRef,
    sessionsBoxRef,
    chatBoxRef,
    startDrag,
    /** 挂载稳定期标志：false 时调用方应把栏宽 transitionDuration 置 0ms（宽度调整瞬变） */
    layoutStable,
  };
}
