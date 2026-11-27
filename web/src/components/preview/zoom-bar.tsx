"use client";

import { Tip } from "@/components/ui/tooltip";
import { useEffect, type ReactNode, type RefObject } from "react";
import { Minus, Plus } from "lucide-react";
import { cn } from "@/lib/utils";

export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 2;
export const ZOOM_STEP = 0.1;

export function clampZoom(value: number) {
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(value * 10) / 10));
}

/** Ctrl + 滚轮缩放，和 Excel 一致；React 的 onWheel 是 passive，必须原生监听才能拦掉页面缩放 */
export function useCtrlWheelZoom(ref: RefObject<HTMLElement | null>, enabled: boolean, onStep: (dir: 1 | -1) => void) {
  useEffect(() => {
    if (!enabled) return;
    const el = ref.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      onStep(event.deltaY < 0 ? 1 : -1);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [ref, enabled, onStep]);
}

/**
 * 预览统一底条：左侧放各查看器自己的信息（页码 / sheet 标签），右侧是缩放控件。
 * zoom 是相对「自适应大小」的倍率，100% 即引擎自身排版宽；口径与 SheetView 底条一致。
 */
export function ZoomBar({
  zoom,
  onChange,
  children,
  className,
}: {
  zoom: number;
  onChange: (zoom: number) => void;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn("flex h-9 shrink-0 items-center gap-1 border-t border-border-subtle bg-neutral-50 px-2", className)}
    >
      <div className="flex min-w-0 flex-1 items-center gap-1">{children}</div>
      <div className="ml-2 flex shrink-0 items-center gap-0.5 border-l border-border-subtle pl-2">
        <Tip label="缩小">
          <button
            type="button"
            aria-label="缩小"
            disabled={zoom <= ZOOM_MIN}
            onClick={() => onChange(clampZoom(zoom - ZOOM_STEP))}
            className="flex size-6 items-center justify-center rounded text-neutral-500 transition-colors hover:bg-white hover:text-neutral-800 disabled:pointer-events-none disabled:opacity-35"
          >
            <Minus size={13} strokeWidth={2} />
          </button>
        </Tip>
        <input
          type="range"
          aria-label="缩放比例"
          min={ZOOM_MIN * 100}
          max={ZOOM_MAX * 100}
          step={ZOOM_STEP * 100}
          value={Math.round(zoom * 100)}
          onChange={(event) => onChange(clampZoom(Number(event.target.value) / 100))}
          className="h-4 w-[72px] cursor-grab accent-neutral-500 active:cursor-grabbing [&::-webkit-slider-thumb]:transition-transform [&:active::-webkit-slider-thumb]:scale-95 [&:hover::-webkit-slider-thumb]:scale-110"
        />
        <Tip label="放大">
          <button
            type="button"
            aria-label="放大"
            disabled={zoom >= ZOOM_MAX}
            onClick={() => onChange(clampZoom(zoom + ZOOM_STEP))}
            className="flex size-6 items-center justify-center rounded text-neutral-500 transition-colors hover:bg-white hover:text-neutral-800 disabled:pointer-events-none disabled:opacity-35"
          >
            <Plus size={13} strokeWidth={2} />
          </button>
        </Tip>
        <Tip label="重置为 100%">
          <button
            type="button"
            onClick={() => onChange(1)}
            className="w-10 text-right text-[11px] tabular-nums text-neutral-500 transition-colors hover:text-neutral-800"
          >
            {Math.round(zoom * 100)}%
          </button>
        </Tip>
      </div>
    </div>
  );
}
