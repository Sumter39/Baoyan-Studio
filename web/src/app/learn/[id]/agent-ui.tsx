"use client";

import { cn } from "@/lib/utils";

/**
 * Agent 界面微动效原语（BoardUI / Libraries.dev 同类件的手写实现）：
 * 生成态的「生命感」三件套 + 视觉化进度件，供各场景共用。
 */

/** 助手头像：静态渐变圆球（不走 sparkle/字母方块那套） */
export function BotAvatar({ size = 24, className }: { size?: number; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-neutral-600 via-neutral-800 to-neutral-950 shadow-[inset_0_1px_1px_#ffffff2e,0_1px_2px_#00000026]",
        className,
      )}
      style={{ width: size, height: size }}
    >
      <span className="h-[30%] w-[30%] rounded-full bg-white/85 blur-[0.5px]" />
    </span>
  );
}

/** 思考光点：三粒交错上浮的圆点，用于生成等待态 */
export function ThinkingOrbs({ className }: { className?: string }) {
  return (
    <span aria-hidden className={cn("inline-flex items-center gap-[3px]", className)}>
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="agent-orb h-1 w-1 rounded-full bg-neutral-500"
          style={{ animationDelay: `${i * 0.16}s` }}
        />
      ))}
    </span>
  );
}

/** 流光边框：加在 relative overflow-hidden rounded-* 容器上，生成中的卡片描边流光 */
export function BorderBeam() {
  return <span aria-hidden className="agent-beam absolute inset-0 rounded-[inherit]" />;
}

/** 分段进度点条：一段一格，颜色即状态（复习评分 / 出题进度） */
export function ProgressDots({
  total,
  index,
  colors = [],
  className,
}: {
  total: number;
  /** 已走过的格数 */
  index: number;
  /** 每一段自己的颜色类（长度不足时用默认灰），如 "bg-emerald-500" */
  colors?: string[];
  className?: string;
}) {
  return (
    <span aria-hidden className={cn("flex items-center gap-1", className)}>
      {Array.from({ length: total }, (_, i) => (
        <span
          key={i}
          className={cn(
            "h-1 flex-1 rounded-full transition-colors duration-300",
            colors[i] || (i < index ? "bg-neutral-800" : "bg-neutral-300"),
          )}
        />
      ))}
    </span>
  );
}

/** 环形进度：环内放百分比数字 */
export function Ring({
  percent,
  size = 40,
  stroke = 3.5,
  className,
  children,
}: {
  percent: number;
  size?: number;
  stroke?: number;
  className?: string;
  children?: React.ReactNode;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const p = Math.min(1, Math.max(0, percent));
  return (
    <span
      aria-hidden
      className={cn("relative inline-flex shrink-0 items-center justify-center", className)}
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" className="stroke-neutral-200" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - p)}
          className={cn(
            "transition-[stroke-dashoffset] duration-500",
            p >= 1 ? "stroke-emerald-500" : "stroke-neutral-800",
          )}
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center">{children}</span>
    </span>
  );
}
