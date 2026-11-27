"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { readSessionMemory, useScrollMemory, writeSessionMemory } from "@/hooks/use-scroll-memory";
import { DomFind } from "./find";
import { ZoomBar, clampZoom, useCtrlWheelZoom, ZOOM_STEP } from "./zoom-bar";
import "@file-viewer/pptx/styles.css";

/** PPTX / PPTM / PPSX / POTX 原始文件直接预览：浏览器内解析，不转 PDF */
export function PptxView({ src, className, active = true, memoryKey }: { src: string; className?: string; active?: boolean; memoryKey?: string }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"loading" | "ok" | "error">("loading");
  const [progress, setProgress] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [zoomHydrated, setZoomHydrated] = useState(false);
  const scrollRef = useScrollMemory(memoryKey ? `${memoryKey}:scroll` : null, active, state === "ok");
  // 100% 即引擎的 contain 自适应尺寸。引擎 setZoom 的入参是「自然尺寸的百分比」，
  // 而打开时走 contain 渲染（占容器的比例由窗口决定），所以要乘上自适应时占自然尺寸的百分比
  const viewerRef = useRef<{
    destroy: () => void;
    setZoom: (percent: number) => Promise<void>;
    slideDimensions: { width: number; height: number } | null;
  } | null>(null);
  const zoomRef = useRef(1);
  const fitRef = useRef(100);
  const applyZoom = useCallback((next: number) => {
    const clamped = clampZoom(next);
    zoomRef.current = clamped;
    setZoom(clamped);
    void viewerRef.current?.setZoom(clamped * fitRef.current);
  }, []);
  useCtrlWheelZoom(scrollRef, state === "ok", (dir) => applyZoom(zoomRef.current + dir * ZOOM_STEP));

  useEffect(() => {
    if (!memoryKey) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setZoomHydrated(true);
      return;
    }
    const memory = readSessionMemory<{ zoom?: number }>(`${memoryKey}:zoom`);
    if (memory?.zoom != null && Number.isFinite(memory.zoom)) applyZoom(memory.zoom);
    setZoomHydrated(true);
  }, [memoryKey, applyZoom]);

  useEffect(() => {
    if (memoryKey && zoomHydrated) writeSessionMemory(`${memoryKey}:zoom`, { zoom });
  }, [memoryKey, zoom, zoomHydrated]);

  useEffect(() => {
    let alive = true;
    let viewer: { destroy: () => void } | null = null;

    (async () => {
      try {
        const res = await fetch(src, { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buffer = await res.arrayBuffer();
        const { PptxViewer } = await import("@file-viewer/pptx");
        const host = hostRef.current;
        if (!alive || !host) return;
        host.replaceChildren();
        const instance = await PptxViewer.open(buffer, host, {
          workerUrl: "/preview/pptx.worker.js",
          workerType: "module",
          fitMode: "contain",
          lazySlides: true,
          onProgress: (value) => {
            if (alive && typeof value === "number") setProgress(Math.round(value));
          },
          onRenderComplete: () => {
            if (!alive || !host) return;
            // 自适应渲染完成后记录「当前 fit 占自然尺寸的百分比」，缩放按它换算
            const dims = instance.slideDimensions;
            if (dims && host.clientWidth > 0 && host.clientHeight > 0) {
              fitRef.current = Math.max(
                1,
                Math.round(
                  Math.min(host.clientWidth / dims.width, host.clientHeight / dims.height) * 100,
                ),
              );
            }
            if (alive) {
              void instance.setZoom(zoomRef.current * fitRef.current).finally(() => {
                if (alive) setState("ok");
              });
            }
          },
          onError: (error) => {
            console.error("[pptx-view]", error);
            if (alive) setState("error");
          },
        });
        if (!alive) {
          instance.destroy();
          return;
        }
        viewer = instance;
        viewerRef.current = instance;
      } catch (error) {
        console.error("[pptx-view]", error);
        if (alive) setState("error");
      }
    })();

    return () => {
      alive = false;
      try {
        viewer?.destroy();
      } catch {
        // 加载未完成时销毁由组件卸载替代
      }
      viewerRef.current = null;
    };
  }, [src]);

  return (
    <div className={cn("flex h-full flex-col bg-neutral-100", className)}>
      {/* 外层必须是滚动容器：PptxViewer 从渲染目标的父级往上找 overflow，窗口化才跟得上滚动 */}
      <div className="preview-pptx min-h-0 flex-1 overflow-auto scroll-inset-b" ref={scrollRef}>
        <div ref={hostRef} className="min-h-full w-full" />
      </div>
      <DomFind targetRef={scrollRef} />
      {state === "loading" ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 text-[13px] text-neutral-500">
          <Loader2 size={14} className="animate-spin" />
          正在解析幻灯片{progress > 0 ? ` ${progress}%` : "…"}
        </div>
      ) : null}
      {state === "error" ? (
        <div className="absolute inset-0 flex items-center justify-center text-[13px] text-neutral-500">
          幻灯片解析失败，请下载查看
        </div>
      ) : null}
      <ZoomBar zoom={zoom} onChange={applyZoom} />
    </div>
  );
}