"use client";

import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";
import "./progress-front.css";

/** 进度条亮头：与实心条同高的渐隐尾迹 + 扁平柔光；variant="C" 追加 16 个粒子的喷流（只有粒子在动） */
export function ProgressFrontEffect({
  variant,
  color = "#10b981",
  left,
  transition = false,
}: {
  variant: string;
  color?: string;
  left?: string;
  transition?: boolean;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "progress-option-front",
        transition && "transition-[left] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
      )}
      style={{ left, "--green": color } as CSSProperties}
    >
      <span className="progress-option-tail" data-testid="progress-head" />
      {variant === "C" ? (
        <svg className="progress-option-spray" viewBox="-86 -30 118 60" aria-hidden>
          {Array.from({ length: 16 }, (_, index) => (
            <circle
              key={index}
              cx={0}
              cy={0}
              r={index % 3 === 0 ? 1.4 : 0.8}
              className="progress-option-spark"
              style={
                {
                  "--spark-x": `${-20 - ((index * 13) % 54)}px`,
                  "--spark-y": `${(index % 2 ? 1 : -1) * (6 + ((index * 7) % 18))}px`,
                  animationDuration: `${640 + ((index * 53) % 320)}ms`,
                  animationDelay: `${-index * 109}ms`,
                } as CSSProperties
              }
            />
          ))}
        </svg>
      ) : null}
      <span className="progress-option-halo" />
    </span>
  );
}
