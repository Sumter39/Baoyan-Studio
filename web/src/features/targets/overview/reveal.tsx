"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * 统计卡入场：进入视口播一次，之后滚回来不再重播。
 * 动画本身写在 globals.css（.stats-reveal.is-played 下的 stat-* 类），
 * 组件只负责加类，避免把整块统计逻辑搬进客户端。
 */
export function StatsReveal({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [played, setPlayed] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setPlayed(true);
        io.disconnect();
      },
      { threshold: 0.3 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div ref={ref} className={played ? "stats-reveal is-played" : "stats-reveal"}>
      {children}
    </div>
  );
}
