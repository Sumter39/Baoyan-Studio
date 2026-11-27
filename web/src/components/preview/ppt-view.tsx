"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { readSessionMemory, writeSessionMemory } from "@/hooks/use-scroll-memory";

/** 老版 `.ppt/.pot` 原始文件直接预览：浏览器内解析，单页切换 */
export function PptView({ src, className, active = true, memoryKey }: { src: string; className?: string; active?: boolean; memoryKey?: string }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<{ next: () => void; previous: () => void; goTo: (index: number) => void; destroy: () => void } | null>(null);
  const [state, setState] = useState<"loading" | "ok" | "error">("loading");
  const [index, setIndex] = useState(0);
  const [total, setTotal] = useState(0);
  const indexMemoryReadyRef = useRef(false);

  useEffect(() => {
    let alive = true;

    (async () => {
      try {
        const res = await fetch(src, { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buffer = await res.arrayBuffer();
        const { createSlideViewer } = await import("@file-viewer/ppt");
        const host = hostRef.current;
        if (!alive || !host) return;
        host.replaceChildren();
        const viewer = createSlideViewer(host, {
          worker: true,
          workerUrl: "/preview/ppt.worker.js",
          onSlideChange: (value) => {
            if (!alive) return;
            setIndex(value);
            setState("ok");
          },
          onError: (error) => {
            console.error("[ppt-view]", error);
            if (alive) setState("error");
          },
        });
        viewerRef.current = viewer;
        const doc = await viewer.load(new Blob([buffer]));
        if (!alive) {
          viewer.destroy();
          return;
        }
        setTotal(doc.slides.length);
      } catch (error) {
        console.error("[ppt-view]", error);
        if (alive) setState("error");
      }
    })();

    return () => {
      alive = false;
      try {
        viewerRef.current?.destroy();
      } catch {
        // 已销毁
      }
      viewerRef.current = null;
    };
  }, [src]);

  useEffect(() => {
    if (!active || !memoryKey || !total) return;
    indexMemoryReadyRef.current = false;
    const memory = readSessionMemory<{ index?: number }>(`${memoryKey}:page`);
    if (memory?.index != null && Number.isInteger(memory.index)) {
      viewerRef.current?.goTo(Math.min(Math.max(0, memory.index), total - 1));
    }
    indexMemoryReadyRef.current = true;
  }, [active, memoryKey, total]);

  useEffect(() => {
    if (active && memoryKey && indexMemoryReadyRef.current) writeSessionMemory(`${memoryKey}:page`, { index });
  }, [active, index, memoryKey]);

  const move = useCallback((step: -1 | 1) => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    if (step < 0) viewer.previous();
    else viewer.next();
  }, []);

  return (
    <div className={cn("relative h-full bg-neutral-100", className)}>
      <div ref={hostRef} className="h-full" />
      {state === "loading" ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 text-[13px] text-neutral-500">
          <Loader2 size={14} className="animate-spin" />
          正在解析幻灯片…
        </div>
      ) : null}
      {state === "error" ? (
        <div className="absolute inset-0 flex items-center justify-center text-[13px] text-neutral-500">
          旧版 PPT 解析失败，请下载查看
        </div>
      ) : null}
      {state === "ok" && total > 0 ? (
        <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full bg-black/55 py-0.5 pl-0.5 pr-2.5 text-white">
          <button
            type="button"
            aria-label="上一页"
            onClick={() => move(-1)}
            disabled={index <= 0}
            className="flex size-6 items-center justify-center rounded-full transition-colors hover:bg-white/15 disabled:opacity-30"
          >
            <ChevronLeft size={14} />
          </button>
          <span className="text-[11px] tabular-nums">
            {index + 1} / {total}
          </span>
          <button
            type="button"
            aria-label="下一页"
            onClick={() => move(1)}
            disabled={index >= total - 1}
            className="flex size-6 items-center justify-center rounded-full transition-colors hover:bg-white/15 disabled:opacity-30"
          >
            <ChevronRight size={14} />
          </button>
        </div>
      ) : null}
    </div>
  );
}