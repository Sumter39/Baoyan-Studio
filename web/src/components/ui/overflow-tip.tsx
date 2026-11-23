"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type CSSProperties,
  type ReactElement,
  type RefCallback,
} from "react";
import { cn } from "@/lib/utils";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

export type TipSide = "top" | "right" | "bottom" | "left";

/** 浅色浮卡：和课程左栏同一套材质；group 供尖角按 data-side 自适应 */
const lightTip =
  "group relative max-w-[280px] rounded-lg border border-neutral-150 bg-white px-2.5 py-1.5 text-xs font-medium leading-5 text-[#404040] shadow-[0_4px_16px_rgba(0,0,0,0.08)]";
/** 只保留淡入 + 缩放；横向/纵向滑入会在贴边场景压到分割线 */
const lightTipStyle = {
  "--tw-enter-translate-x": "0px",
  "--tw-enter-translate-y": "0px",
} as CSSProperties;

const caret = "pointer-events-none absolute overflow-visible fill-white stroke-neutral-150";

/** 四面开口尖角：只描两条斜边，底边由白填充压住卡片边框 */
function TipCaret() {
  return (
    <>
      <svg
        aria-hidden
        width={8}
        height={16}
        viewBox="0 0 8 16"
        strokeWidth={1}
        className={cn(caret, "-left-[7px] top-1/2 hidden -translate-y-1/2 group-data-[side=right]:block")}
      >
        <path d="M8 0 L0 8 L8 16" />
      </svg>
      <svg
        aria-hidden
        width={8}
        height={16}
        viewBox="0 0 8 16"
        strokeWidth={1}
        className={cn(caret, "-right-[7px] top-1/2 hidden -translate-y-1/2 group-data-[side=left]:block")}
      >
        <path d="M0 0 L8 8 L0 16" />
      </svg>
      <svg
        aria-hidden
        width={16}
        height={8}
        viewBox="0 0 16 8"
        strokeWidth={1}
        className={cn(caret, "-bottom-[7px] left-1/2 hidden -translate-x-1/2 group-data-[side=top]:block")}
      >
        <path d="M0 0 L8 8 L16 0" />
      </svg>
      <svg
        aria-hidden
        width={16}
        height={8}
        viewBox="0 0 16 8"
        strokeWidth={1}
        className={cn(caret, "-top-[7px] left-1/2 hidden -translate-x-1/2 group-data-[side=bottom]:block")}
      >
        <path d="M0 8 L8 0 L16 8" />
      </svg>
    </>
  );
}

/** 浅色浮卡内容：图标按钮也可以直接用 */
export function LightTipContent({
  side = "right",
  sideOffset = 16,
  caret: showCaret = true,
  className,
  maxWidth,
  children,
  ...props
}: Omit<ComponentProps<typeof TooltipContent>, "showArrow" | "side" | "sideOffset" | "className" | "style"> & {
  side?: TipSide;
  sideOffset?: number;
  caret?: boolean;
  /** 逐处覆盖字号 / 行高 / 内边距：浮卡尺寸跟随触发元素 */
  className?: string;
  maxWidth?: number;
}) {
  return (
    <TooltipContent
      side={side}
      sideOffset={sideOffset}
      showArrow={false}
      className={cn(lightTip, className)}
      style={maxWidth ? { ...lightTipStyle, maxWidth } : lightTipStyle}
      {...props}
    >
      {showCaret ? <TipCaret /> : null}
      {children}
    </TooltipContent>
  );
}

/**
 * 文本截断检测。ref 用回调形式，节点被替换时重新观察，避免闭包里拿到旧节点；
 * ResizeObserver 负责面板拖拽改宽，字体/布局变化再用定时复测兜底。
 */
export function useTruncated(text: string) {
  const [truncated, setTruncated] = useState(false);
  const nodeRef = useRef<HTMLElement | null>(null);
  const roRef = useRef<ResizeObserver | null>(null);

  const measure = useCallback(() => {
    const el = nodeRef.current;
    if (!el) return;
    setTruncated(el.scrollWidth > el.clientWidth + 1);
  }, []);

  const attach = useCallback<RefCallback<HTMLElement>>(
    (node) => {
      const ro = roRef.current;
      if (nodeRef.current && ro) ro.unobserve(nodeRef.current);
      nodeRef.current = node;
      if (node && ro) ro.observe(node);
      measure();
    },
    [measure],
  );

  useEffect(() => {
    let alive = true;
    const check = () => {
      if (alive) measure();
    };
    const ro = new ResizeObserver(check);
    roRef.current = ro;
    if (nodeRef.current) ro.observe(nodeRef.current);
    const now = window.setTimeout(check, 0);
    const settle = window.setTimeout(check, 250);
    void document.fonts?.ready.then(check);
    window.addEventListener("resize", check);
    return () => {
      alive = false;
      clearTimeout(now);
      clearTimeout(settle);
      window.removeEventListener("resize", check);
      ro.disconnect();
      roRef.current = null;
    };
  }, [measure, text]);

  return { ref: attach, truncated };
}

/**
 * 文本被截断时才挂悬浮卡。children 返回真正的触发器，ref 交给里面的文本节点；
 * 触发器本身保持可聚焦，键盘也能打开。
 */
export function OverflowTip({
  label,
  side = "right",
  sideOffset = 16,
  caret = true,
  maxWidth,
  className,
  force = false,
  children,
}: {
  label: string;
  side?: TipSide;
  sideOffset?: number;
  caret?: boolean;
  maxWidth?: number;
  /** 逐处覆盖字号 / 行高 / 内边距：浮卡尺寸跟随触发元素（如 14px 行配 text-sm，附件芯片 py-1 leading-4） */
  className?: string;
  /** 错误原因等必须始终可见的内容 */
  force?: boolean;
  children: (ref: RefCallback<HTMLElement>) => ReactElement;
}) {
  const { ref, truncated } = useTruncated(label);
  const trigger = children(ref);

  if (!force && !truncated) return trigger;
  return (
    <Tooltip>
      <TooltipTrigger render={trigger} />
      <LightTipContent
        side={side}
        sideOffset={sideOffset}
        caret={caret}
        maxWidth={maxWidth}
        className={className}
      >
        {label}
      </LightTipContent>
    </Tooltip>
  );
}