"use client";

import { useEffect, useRef, useState } from "react";

/**
 * 流式文本平滑渲染（打字机口径）：直播帧到达是「250ms 攒一批整段拍上去」的跳变，
 * 本 hook 把已到达文本当作目标，渲染长度按恒定速率连续追赶——网络抖动被吸收成匀速流动。
 * 目标缩短（整份 artifact 权威帧替换 / 新一轮清空）时立即对齐，不做追赶动画；
 * 追平后停帧，下一个目标增量到来时由 effect 重启循环，空闲零开销。
 *
 * @param enabled false 时直接透传 target 并把内部进度对齐（非流式场景避免粘贴长文出现打字机动画）
 * @param baseCps 基础消费速率（字符/秒）
 * @param catchupSec 积压追平时限：backlog 越大消费越快，最迟约 catchupSec 秒追平
 */
export function useSmoothText(
  target: string,
  opts?: { enabled?: boolean; baseCps?: number; catchupSec?: number },
): string {
  const { enabled = true, baseCps = 200, catchupSec = 1.2 } = opts ?? {};

  const [len, setLen] = useState(() => target.length);
  const lenRef = useRef(len);
  const targetRef = useRef(target);
  const prevTargetLenRef = useRef(target.length);

  useEffect(() => {
    // 权威替换（变短）或重新启用：立即对齐；单次增量超过一个正常攒批（观战 catchup / 权威帧回补）
    // 也立即对齐——中途回来直接看到全文，不从头顶把已生成部分重流一遍
    if (!enabled || target.length < prevTargetLenRef.current || target.length - prevTargetLenRef.current > 1000) {
      lenRef.current = target.length;
      setLen(target.length);
    }
    prevTargetLenRef.current = target.length;
    targetRef.current = target;
  }, [target, enabled]);

  useEffect(() => {
    if (!enabled) return;
    let raf = 0;
    let last = performance.now();
    let lastPaint = 0;
    const tick = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.25);
      last = now;
      const backlog = targetRef.current.length - lenRef.current;
      if (backlog <= 0) {
        raf = 0; // 追平即停，等下一个增量由 effect 重启
        return;
      }
      const speed = Math.max(baseCps, backlog / catchupSec);
      lenRef.current = Math.min(lenRef.current + speed * dt, targetRef.current.length);
      // 渲染节流到 ~30fps：字符流动已足够平滑，18k 级文档 60fps 重切片是白烧预算
      if (now - lastPaint >= 33) {
        lastPaint = now;
        setLen(lenRef.current);
      }
      raf = requestAnimationFrame(tick);
    };
    last = performance.now();
    raf = requestAnimationFrame(tick);
    return () => {
      if (raf) cancelAnimationFrame(raf);
    };
  }, [target, enabled, baseCps, catchupSec]);

  if (!enabled) return target;
  return target.slice(0, Math.floor(len));
}
