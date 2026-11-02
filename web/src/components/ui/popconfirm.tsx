"use client";

import { useState, type ReactNode } from "react";
import { Popover } from "@/components/ui/popover";

/** 锚定触发按钮的气泡确认（删除等轻量危险操作用，不走全局弹窗）；onConfirm 跑完才收起 */
export function PopConfirm({
  title,
  description,
  confirmText = "删除",
  onConfirm,
  children,
  triggerClass,
  triggerTitle,
}: {
  /** 主文案，如「删除「xx.pdf」？」 */
  title?: string;
  description?: string;
  confirmText?: string;
  onConfirm: () => Promise<void> | void;
  /** 触发器内容（一般是图标） */
  children: ReactNode;
  /** 触发按钮样式 */
  triggerClass: string;
  triggerTitle: string;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Popover title={triggerTitle} summary={children} summaryClass={triggerClass} panelClass="w-max min-w-[180px] p-0">
      {(close) => (
        <div className="flex flex-col gap-2 px-3 py-2.5">
          {title ? <p className="text-[12.5px] font-medium text-content-emphasis">{title}</p> : null}
          {description ? <p className="max-w-[220px] text-[11.5px] leading-4 text-neutral-500">{description}</p> : null}
          <div className="flex items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={close}
              className="rounded-md border border-border-subtle px-2 py-1 text-[11.5px] text-neutral-600 transition-colors hover:bg-neutral-50"
            >
              取消
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await onConfirm();
                  close();
                } finally {
                  setBusy(false);
                }
              }}
              className="rounded-md bg-red-600 px-2 py-1 text-[11.5px] font-medium text-white transition-colors hover:bg-red-700 disabled:opacity-60"
            >
              {busy ? "删除中…" : confirmText}
            </button>
          </div>
        </div>
      )}
    </Popover>
  );
}
