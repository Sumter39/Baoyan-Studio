"use client";

import { Loader2, Send, Trash2 } from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/** 操作确认弹窗：遮罩 + 居中卡片，Esc 或点遮罩取消。tone=neutral 用于发送等中性确认 */
export function ConfirmDialog({
  open,
  title,
  subtitle,
  description,
  confirmText = "确认删除",
  busy = false,
  tone = "danger",
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  description?: ReactNode;
  confirmText?: string;
  busy?: boolean;
  tone?: "danger" | "neutral";
  onCancel: () => void;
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

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-6"
      onClick={onCancel}
      style={{ animation: "fade-in 150ms ease-out" }}
    >
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" />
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
            {tone === "danger" ? <Trash2 size={17} /> : <Send size={16} />}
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
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={cn(
              "flex h-8 items-center gap-1.5 rounded-lg px-3 text-[12.5px] font-medium text-white transition-colors disabled:opacity-60",
              tone === "danger" ? "bg-red-600 hover:bg-red-700" : "bg-neutral-900 hover:bg-neutral-800",
            )}
          >
            {busy ? <Loader2 size={13} className="animate-spin" /> : tone === "danger" ? <Trash2 size={13} /> : <Send size={12} />}
            {confirmText}
          </button>
        </div>
      </div>
    </div>
  );
}
