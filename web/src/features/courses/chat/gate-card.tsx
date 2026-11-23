"use client";

import { ShieldAlert } from "lucide-react";

/**
 * 编辑态门禁卡（write-gate 挂起）：AI 准备写章节但用户还有未保存草稿——占输入框槽位，
 * 用户自行保存并退出编辑模式后点确认，本轮才继续写入；不确认就一直等待，停止生成是唯一退出手段。
 */
export function GateCard({ onConfirm, onStop }: { onConfirm: () => void; onStop: () => void }) {
  return (
    <div className="w-full shrink-0 overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-xs">
      <div className="px-4 pb-1 pt-3.5">
        <p className="flex items-center gap-1.5 text-[14px] font-semibold leading-[1.625] text-neutral-900">
          <ShieldAlert size={15} className="shrink-0 text-amber-600" />
          AI 准备修改本章，请先保存你的编辑
        </p>
        <p className="mt-1 text-[13px] leading-[1.625] text-neutral-500">
          章节正文有未保存的草稿。请尽快保存并退出编辑模式，AI 才会开始写入；本轮会一直等待。
        </p>
      </div>
      <div className="flex items-center justify-end gap-1.5 border-t border-neutral-100 px-4 py-2.5">
        <button
          type="button"
          onClick={onStop}
          className="cursor-pointer rounded-lg px-3 py-1.5 text-[13px] text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-900"
        >
          停止生成
        </button>
        <button
          type="button"
          onClick={onConfirm}
          className="cursor-pointer rounded-lg bg-neutral-900 px-3.5 py-1.5 text-[13px] font-medium text-white transition-colors hover:bg-neutral-700"
        >
          已退出编辑模式
        </button>
      </div>
    </div>
  );
}
