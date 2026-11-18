"use client";

import { cn } from "@/lib/utils";

/** 助手头像：静态渐变圆球 */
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
