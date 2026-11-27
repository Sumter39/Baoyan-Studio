"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

/**
 * 对话流滚动位置记忆（ZCode v4 MU store 同款，逆向 app.asar 得出）：模块级 Map + LRU 上限 200。
 * 只活在本页会话内——SPA 内跨板块导航回来恢复原位；整页刷新/重开应用即失（回默认吸底），不落 localStorage。
 * 记录 = {scrollTop, wasPinnedToBottom}：恢复时贴底过 → 直接吸底，没贴底 → 原位恢复。
 */
type ScrollMem = { scrollTop: number; wasPinnedToBottom: boolean };
const scrollMemMap = new Map<string, ScrollMem>();
function scrollMemPut(key: string, mem: ScrollMem) {
  scrollMemMap.delete(key);
  scrollMemMap.set(key, mem);
  while (scrollMemMap.size > 200) scrollMemMap.delete(scrollMemMap.keys().next().value!);
}
function scrollMemGet(key: string): ScrollMem | null {
  const mem = scrollMemMap.get(key);
  if (mem) scrollMemPut(key, mem); // 命中顺带刷新 LRU 新旧度
  return mem ?? null;
}

/**
 * 对话流滚动（ZCode v4 同机制）：默认吸底跟随；用户上滑脱离（距底 >48px）→ 底部浮现「滚动到底部」按钮；
 * 位置按 scrollKey 存模块级内存 Map：跨板块导航恢复原位，刷新/重开应用回默认吸底。
 * 返回列表/内容两个 ref、按钮显隐、滚动处理器与回底动作；内容变化（流式增量、折叠展开）由 ResizeObserver 跟随贴底。
 */
export function useChatScroll({ scrollKey, active }: { scrollKey?: string | null; active: boolean }) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const followRef = useRef(true); // 吸底跟随中：无记忆即跟随
  const progTopRef = useRef<number | null>(null); // 最近一次程序化 scrollTop，识别非用户滚动
  const pendingRestoreRef = useRef<number | null>(null);
  const restoredKeyRef = useRef<string | null | undefined>(undefined);
  const memKeyRef = useRef<string | null>(scrollKey ?? null);
  // key 同步走 effect（render 期不能写 ref）；事件与卸载钩子读到的都是已提交值
  useEffect(() => {
    memKeyRef.current = scrollKey ?? null;
  });
  const lastStateRef = useRef<ScrollMem>({ scrollTop: 0, wasPinnedToBottom: true });
  const [jumpable, setJumpable] = useState(false); // 按钮显隐（ZCode Ye = !following && 有内容）
  const pinnedNow = (el: HTMLDivElement) => el.scrollHeight - el.clientHeight - el.scrollTop <= 48; // ZCode CDn 默认 epsilonPx=48
  // 瞬跳到底（ZCode qt：直接赋值非平滑）；程序化滚动不计为用户滚动
  const stickBottom = useCallback(() => {
    const el = listRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    progTopRef.current = el.scrollTop;
    lastStateRef.current = { scrollTop: el.scrollTop, wasPinnedToBottom: true };
  }, []);
  // 挂载/换 key：每 key 恢复一次——无记忆或上次贴底 → 默认最下面；否则待内容激活后恢复原位。
  // scrollKey 与内容可能同批 commit，active 随之从 false 变 true，布局阶段完成恢复。
  useLayoutEffect(() => {
    if (restoredKeyRef.current !== scrollKey) {
      restoredKeyRef.current = scrollKey;
      setJumpable(false);
      const mem = scrollKey ? scrollMemGet(scrollKey) : null;
      pendingRestoreRef.current = mem && !mem.wasPinnedToBottom ? mem.scrollTop : null;
      followRef.current = !pendingRestoreRef.current;
      if (!pendingRestoreRef.current) stickBottom();
      return;
    }
    const target = pendingRestoreRef.current;
    const el = listRef.current;
    if (target !== null && el && active) {
      pendingRestoreRef.current = null;
      el.scrollTop = Math.min(target, Math.max(0, el.scrollHeight - el.clientHeight));
      progTopRef.current = el.scrollTop;
      lastStateRef.current = { scrollTop: el.scrollTop, wasPinnedToBottom: false };
      followRef.current = false;
      setJumpable(true);
    }
  }, [scrollKey, active, stickBottom]);
  // 内容尺寸变化（流式增量、折叠展开）：跟随中则贴底；脱离时不打扰（ZCode stick-to-bottom 的 resize 通道）
  useEffect(() => {
    const content = contentRef.current;
    if (!content) return;
    const ro = new ResizeObserver(() => {
      if (followRef.current) stickBottom();
    });
    ro.observe(content);
    return () => ro.disconnect();
  }, [stickBottom]);
  // 卸载补写最终态（ZCode Kt 语义）：流式贴底期间离开，回来仍在底部
  useEffect(
    () => () => {
      const key = memKeyRef.current;
      if (key) scrollMemPut(key, lastStateRef.current);
    },
    [],
  );
  const onScroll = () => {
    const el = listRef.current;
    if (!el) return;
    // 程序化滚动（瞬跳/吸底/恢复赋值）：不重判跟随、不写记忆（ZCode Xt programmatic 分支）
    if (progTopRef.current !== null && Math.abs(el.scrollTop - progTopRef.current) < 1) {
      progTopRef.current = null;
      return;
    }
    const pinned = pinnedNow(el);
    if (pinned !== followRef.current) {
      followRef.current = pinned;
      setJumpable(!pinned && active);
    }
    // 用户滚动每次都写记忆（ZCode Xt: user → Jt()）
    lastStateRef.current = { scrollTop: el.scrollTop, wasPinnedToBottom: pinned };
    if (memKeyRef.current) scrollMemPut(memKeyRef.current, lastStateRef.current);
  };
  // 「滚动到底部」（ZCode Zt 链）：恢复跟随 → 瞬跳 → 写记忆
  const jumpToBottom = () => {
    followRef.current = true;
    setJumpable(false);
    stickBottom();
    if (memKeyRef.current) scrollMemPut(memKeyRef.current, lastStateRef.current);
  };
  return { listRef, contentRef, jumpable, onScroll, jumpToBottom };
}
