"use client";

import { Loader2, Send, Trash2 } from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/** 操作确认弹窗：遮罩 + 居中卡片，Esc 或点遮罩取消。tone=neutral 用于发送等中性确认；嵌在固定画布里时传 position="absolute" 只盖住父级。 */
export function ConfirmDialog({
  open,
  title,
  subtitle,
  description,
  confirmText = "确认删除",
  busy = false,
  tone = "danger",
  position = "fixed",
  icon,
  confirmIcon,
  confirmTone,
  secondaryText,
  secondaryIcon,
  secondaryTone = "neutral",
  onCancel,
  onSecondary,
  onConfirm,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  description?: ReactNode;
  confirmText?: string;
  busy?: boolean;
  tone?: "danger" | "neutral";
  /** fixed=盖整个视口（默认）；absolute=只盖最近的定位父级，用于演示画布 */
  position?: "fixed" | "absolute";
  /** 覆盖头部图标（默认随 tone：danger=垃圾桶 / neutral=发送） */
  icon?: ReactNode;
  /** 覆盖确认键图标 */
  confirmIcon?: ReactNode;
  /** 单独指定确认键色调，不改变头部图标语气 */
  confirmTone?: "danger" | "neutral";
  /** 取消与确认之间的第三个动作（如「不保存」） */
  secondaryText?: string;
  secondaryIcon?: ReactNode;
  /** 第三动作的色调：danger=红（丢弃类危险操作） */
  secondaryTone?: "neutral" | "danger";
  onCancel: () => void;
  onSecondary?: () => void;
  onConfirm: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onCancel]);

  if (!open) return null;
  const primaryTone = confirmTone ?? tone;

  return (
    <div
      className={cn(
        position,
        "inset-0 z-[60] flex items-center justify-center p-6",
      )}
      onClick={onCancel}
      style={{ animation: "fade-in 150ms ease-out" }}
    >
      <div className="absolute inset-0 bg-black/25 backdrop-blur-[1px]" />
      <div
        className="relative w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        style={{ animation: "modal-in 200ms cubic-bezier(0.16, 1, 0.3, 1)" }}
      >
        <div className="flex items-center gap-3">
          <span
            className={cn(
              "flex size-10 shrink-0 items-center justify-center rounded-full",
              tone === "danger" ? "bg-red-50 text-red-600" : "bg-neutral-100 text-neutral-700",
            )}
          >
            {icon ?? (tone === "danger" ? <Trash2 size={17} /> : <Send size={16} />)}
          </span>
          <div className="min-w-0">
            <div className="text-[14px] font-semibold text-content-emphasis">{title}</div>
            {subtitle ? <div className="truncate text-[12px] text-neutral-500">{subtitle}</div> : null}
          </div>
        </div>
        {description ? (
          <p className="mt-3 text-[12.5px] leading-5 text-neutral-600">{description}</p>
        ) : null}
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="h-8 rounded-lg border border-border-subtle px-3 text-[12.5px] text-neutral-600 transition-colors hover:bg-neutral-50"
          >
            取消
          </button>
          {secondaryText ? (
            <button
              type="button"
              onClick={onSecondary}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-[12.5px] transition-colors",
                secondaryTone === "danger"
                  ? "border-red-200 text-red-600 hover:bg-red-50"
                  : "border-border-subtle text-neutral-600 hover:bg-neutral-50",
              )}
            >
              {secondaryIcon}
              {secondaryText}
            </button>
          ) : null}
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={cn(
              "flex h-8 items-center gap-1.5 rounded-lg px-3 text-[12.5px] font-medium text-white transition-colors disabled:opacity-60",
              primaryTone === "danger" ? "bg-red-600 hover:bg-red-700" : "bg-neutral-900 hover:bg-neutral-800",
            )}
          >
            {busy ? (
              <Loader2 size={13} className="animate-spin" />
            ) : (
              (confirmIcon ?? (primaryTone === "danger" ? <Trash2 size={13} /> : <Send size={12} />))
            )}
            {confirmText}
          </button>
        </div>
      </div>
    </div>
  );
}
