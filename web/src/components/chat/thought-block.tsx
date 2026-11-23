"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Brain, ChevronRight } from "lucide-react";

/**
 * 思考块：结构与交互照抄 ZCode 的 Reasoning 组件（app.asar styles-Dv5E6Odo.js 逆向）。
 * 折叠行 = Brain 图标 + 标题 + 右 ChevronRight（hover 显现、展开转 90°）；
 * 流式中标题「正在思考」走渐变流动字，收起时右侧滚动展示思考最新一行（两端渐隐遮罩、视图钉最右）；
 * 展开区 = 左竖线引用样式 + 240px 内滚 + 贴底自动跟随；秒表口径为思考阶段墙钟（秒级向上取整）。
 */
export function ThoughtBlock({ thought, seconds, live = false }: { thought: string; seconds?: number | null; live?: boolean }) {
  const [open, setOpen] = useState(false);
  const userTouched = useRef(false);
  const [liveSeconds, setLiveSeconds] = useState(0);
  useEffect(() => {
    if (!live) return;
    const start = Date.now();
    const tick = () => setLiveSeconds(Math.max(1, Math.ceil((Date.now() - start) / 1000)));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [live]);
  // 收起时展示思考最新一行（ZCode Egn：从后往前找第一个非空行）
  const lastLine = useMemo(() => {
    const lines = thought.replace(/\r\n?/g, "\n").split("\n");
    for (let i = lines.length - 1; i >= 0; i--) {
      const t = lines[i]?.trim() ?? "";
      if (t) return t;
    }
    return "";
  }, [thought]);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const savedScroll = useRef(0);
  // 展开时恢复上次滚动位置（首次为最上面），不自动贴底
  useEffect(() => {
    const el = scrollRef.current;
    if (open && el) el.scrollTop = savedScroll.current;
  }, [open]);
  const shownSeconds = live ? liveSeconds : (seconds ?? (liveSeconds > 0 ? liveSeconds : null));
  return (
    <div className="group/reasoning flex min-w-0 flex-col">
      <button
        onClick={() => {
          userTouched.current = true;
          setOpen((v) => !v);
        }}
        className="inline-flex max-w-full min-w-0 cursor-pointer items-center gap-2 self-start text-left text-[14px] text-neutral-500 transition-colors hover:text-neutral-700"
      >
        <Brain className={`size-4 shrink-0 text-current ${live ? "thinking-breathe" : ""}`} />
        <span className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap" data-reasoning-label="true">
          {live ? (
            <span className="animated-gradient-text font-medium">正在思考</span>
          ) : (
            <>
              <span className="font-medium">思考</span>
              <span className="font-normal">·</span>
              <span className="font-normal tabular-nums">{shownSeconds ? `持续了 ${shownSeconds} 秒` : "持续了几秒"}</span>
            </>
          )}
        </span>
        {live && !open && lastLine ? (
          <span
            ref={(el) => {
              if (el) el.scrollLeft = el.scrollWidth;
            }}
            className="min-w-0 flex-1 overflow-hidden whitespace-nowrap text-[14px] text-neutral-500"
            style={{
              maskImage: "linear-gradient(to right, transparent 0, black 16px, black calc(100% - 16px), transparent 100%)",
              WebkitMaskImage: "linear-gradient(to right, transparent 0, black 16px, black calc(100% - 16px), transparent 100%)",
            }}
          >
            {lastLine}
          </span>
        ) : null}
        <ChevronRight
          className={`size-4 shrink-0 text-current transition-[opacity,transform] ${open ? "rotate-90 opacity-100" : "rotate-0 opacity-0 group-hover/reasoning:opacity-100"}`}
        />
      </button>
      {open ? (
        <div className="pt-3">
          <div
            ref={scrollRef}
            onScroll={(e) => {
              savedScroll.current = e.currentTarget.scrollTop;
            }}
            data-quote-source="thought"
            className="ml-2 max-h-60 space-y-2 overflow-auto border-l border-neutral-200 pl-3.5 text-[14px] leading-[1.625] text-neutral-500"
          >
            <div className="min-w-0 whitespace-pre-wrap break-words">{thought}</div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
