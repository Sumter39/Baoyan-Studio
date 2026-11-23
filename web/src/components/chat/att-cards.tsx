"use client";

import { type ReactNode } from "react";
import { Loader2, X } from "lucide-react";
import { FileTypeIcon } from "@/components/file-type-icon";
import { cn } from "@/lib/utils";

/**
 * 附件展示卡（指令卡行、会话附件栏、对话气泡三处共用），实值对齐 DeepSeek 官网逆向结果：
 * 文档 = 宽卡两行（56 高、16px 圆角、边框 rgba(0,0,0,.1)、名字 + 「EXT 大小」meta #81858C），
 * 图片 = 56×56 圆角 16 真图（底 #F5F6F7、悬停盖 24% 黑遮罩），两类等高。
 * × 纯图标无底（整体浅色基调，不用官网深灰实心圆）：文档上灰叉 #737373 悬停加深，
 *   图片遮罩上白叉带轻投影；统一 18px 热区、右上角框内、悬停才显形。
 * 有叉的卡文字右侧预留 32px（叉带 24px + 8px 空隙），卡宽自然加长，字不钻叉底。
 * 悬停 = 官网背景变灰 + 轻阴影；不用 title 悬浮提示（官网卡无 tooltip）。
 */

/** 官网口径的大小文案：TXT 3B / TXT 2.42KB（<1KB 显 B 整数，KB/MB 两位小数） */
const fmtAttSize = (n: number): string =>
  n < 1024 ? `${n}B` : `${(n / 1024).toFixed(2)}KB`;

/** 图片缩略图卡：56×56 真图，busy 转圈罩（解析/上传中）；× 悬停显形、收在图框内右上角 */
export function AttImageThumb({
  src,
  alt,
  onClick,
  onRemove,
  busy = false,
  className,
}: {
  src: string;
  alt: string;
  onClick?: () => void;
  onRemove?: () => void;
  busy?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("group/img relative", className)}>
      <button
        type="button"
        onClick={onClick}
        aria-label={`预览 ${alt}`}
        className="block size-14 overflow-hidden rounded-2xl bg-[#f5f6f7] transition-shadow group-hover/img:shadow-[0_2px_8px_rgba(0,0,0,0.08)]"
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- 缩略图走 asset/blob 直链，不走 next/image */}
        <img src={src} alt={alt} className="size-full object-cover" />
      </button>
      {/* 悬停遮罩（官网同款 24% 黑罩）：盖在图上、点击穿透 */}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 rounded-2xl bg-black/25 opacity-0 transition-opacity group-hover/img:opacity-100"
      />
      {busy ? (
        <span className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-2xl bg-white/70">
          <Loader2 size={18} className="animate-spin text-neutral-500" />
        </span>
      ) : null}
      {onRemove ? (
        <button
          type="button"
          onClick={onRemove}
          aria-label="移除图片"
          className="absolute right-1 top-1 flex size-[18px] items-center justify-center text-white opacity-0 transition-opacity [filter:drop-shadow(0_1px_2px_rgba(0,0,0,0.45))] group-hover/img:opacity-100"
        >
          <X size={11} />
        </button>
      ) : null}
    </div>
  );
}

/** 文档宽卡：类型图标 + 文件名 + 副行（默认「EXT 大小」#81858C；解析态/失败态/已清除由 meta 覆盖文案） */
export function AttDocCard({
  name,
  ext,
  size,
  meta,
  icon,
  onClick,
  onRemove,
  dimmed = false,
  className,
}: {
  name: string;
  ext: string;
  size?: number;
  /** 副行覆盖（解析中… / 红字解析失败 / 已清除），自带配色；默认「EXT 大小」 */
  meta?: ReactNode;
  /** 图标位覆盖（解析中转圈） */
  icon?: ReactNode;
  onClick?: () => void;
  onRemove?: () => void;
  /** 已清除的会话条目：整卡降透明度占位 */
  dimmed?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "group/doc relative flex h-14 items-center gap-2 rounded-2xl border border-black/10 bg-white pl-2.5 shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition-[background-color,box-shadow] hover:bg-[rgba(38,49,72,0.06)] hover:shadow-[0_2px_8px_rgba(0,0,0,0.08)]",
        dimmed && "opacity-55",
        className,
      )}
    >
      <button
        type="button"
        onClick={onClick}
        className={cn(
          "flex min-w-0 flex-1 items-center gap-2 py-1.5 text-left",
          onRemove ? "pr-8" : "pr-2.5",
        )}
      >
        {icon ?? <FileTypeIcon ext={ext} size={28} />}
        <span className="min-w-0">
          <span className="block max-w-[160px] truncate text-[12px] leading-4 text-neutral-800">{name}</span>
          <span className="block max-w-[160px] truncate text-[10px] leading-4 text-[#81858c]">
            {meta ?? `${ext.toUpperCase()}${size != null ? ` ${fmtAttSize(size)}` : ""}`}
          </span>
        </span>
      </button>
      {onRemove ? (
        <button
          type="button"
          onClick={onRemove}
          aria-label="移除"
          className="absolute right-1.5 top-1.5 flex size-[18px] items-center justify-center text-neutral-500 opacity-0 transition-opacity group-hover/doc:opacity-100 hover:text-neutral-700"
        >
          <X size={11} />
        </button>
      ) : null}
    </div>
  );
}
