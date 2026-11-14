"use client";

import { useEffect, useState } from "react";
import { ChevronRight, Loader2, MailPlus } from "lucide-react";
import { createPortal } from "react-dom";
import { toast } from "@/lib/toast";
import { IconSpark } from "@/components/icons";
import { MailBind } from "@/components/mail-bind";
import { cn } from "@/lib/utils";

/** 可点击的统计行：徽标计数 + 右箭头，让「能点」在 UI 上可见 */
function FooterAction({
  label,
  count,
  tone,
  disabled,
  onClick,
}: {
  label: string;
  count: number;
  /** 徽标配色：red = 待处理动作（触发动机），blue = 需要人工确认 */
  tone: "red" | "blue";
  disabled: boolean;
  onClick: () => void;
}) {
  const active = !disabled && count > 0;
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "group flex h-9 w-full items-center gap-2 rounded-lg px-2 text-[13px] transition-colors",
        active
          ? "cursor-pointer text-neutral-700 hover:bg-neutral-100"
          : "cursor-default text-neutral-400",
      )}
    >
      <span className={cn("font-medium", active && "group-hover:text-content-emphasis")}>
        {label}
      </span>
      <span className="ml-auto flex shrink-0 items-center gap-1">
        {count > 0 ? (
          <span
            className={cn(
              "flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1.5 text-[11px] font-semibold tabular-nums",
              tone === "red" ? "bg-red-600 text-white" : "bg-blue-600 text-white",
            )}
          >
            {count}
          </span>
        ) : (
          <span className="text-[12px] tabular-nums">0</span>
        )}
        <ChevronRight
          size={14}
          className={cn(
            "transition-transform duration-150",
            active
              ? "text-neutral-300 group-hover:translate-x-0.5 group-hover:text-neutral-500"
              : "text-neutral-200",
          )}
        />
      </span>
    </button>
  );
}

/** 秒 → 「45 秒」/「2 分 30 秒」 */
function fmtDur(sec: number): string {
  if (sec < 60) return `${sec} 秒`;
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return s > 0 ? `${m} 分 ${s} 秒` : `${m} 分`;
}

/**
 * 导师抽屉底部固定块：AI 助手（来信分析入口）+ 绑定收件邮箱。
 * 统计与操作都通过 window 事件与 /advisors 页面主体联动（advisors:ai-* 事件）。
 */
export function AdvisorDrawerFooter({
  unanalyzed,
  pending,
}: {
  unanalyzed: number;
  pending: number;
}) {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number; etaSec: number | null } | null>(null);
  const [bindOpen, setBindOpen] = useState(false);
  /** 分析前确认弹窗：会真实调用模型并生成待确认草稿，先确认再执行；耗时按历史平均动态预估 */
  const [confirmOpen, setConfirmOpen] = useState(false);
  /** 弹窗里的耗时预估文案；无历史数据时为 null，回退固定说法 */
  const [etaText, setEtaText] = useState<string | null>(null);

  // 弹窗打开时拉预估依据：历史平均单导师耗时 × 待分析导师数 ÷ 4 路并发
  useEffect(() => {
    if (!confirmOpen) return;
    let alive = true;
    fetch("/api/ai/analyze-advisors")
      .then((r) => r.json())
      .then((j: { avgMs?: number | null; pendingAdvisors?: number }) => {
        if (!alive) return;
        if (j.avgMs && j.pendingAdvisors) {
          const sec = Math.ceil((j.avgMs * j.pendingAdvisors) / 4 / 1000);
          setEtaText(`预计约 ${fmtDur(sec)}（${j.pendingAdvisors} 位导师，按历史平均耗时估算）`);
        } else {
          setEtaText(null);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [confirmOpen]);

  const analyze = async () => {
    if (busy || unanalyzed === 0) return;
    setBusy(true);
    setProgress({ done: 0, total: unanalyzed, etaSec: null });
    // 开发预览：URL 带 ?mockProgress 时走假进度演示 UI，不调用模型
    if (new URLSearchParams(window.location.search).has("mockProgress")) {
      const t0 = Date.now();
      for (let done = 1; done <= unanalyzed; done++) {
        await new Promise((r) => setTimeout(r, 900));
        const elapsed = (Date.now() - t0) / 1000;
        setProgress({
          done,
          total: unanalyzed,
          etaSec: done < unanalyzed ? Math.ceil((elapsed / done) * (unanalyzed - done)) : null,
        });
      }
      toast.success("（预览模式）分析完成");
      setBusy(false);
      setProgress(null);
      return;
    }
    try {
      const startedAt = Date.now();
      const res = await fetch("/api/ai/analyze-advisors", { method: "POST" });
      // 校验失败（如未指派模型）仍是普通 JSON
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        toast.error(j.error ?? "分析失败，请重试");
        return;
      }
      if (!res.body) {
        toast.error("当前环境不支持流式响应");
        return;
      }
      // SSE：每位导师完成推一条进度，结束推汇总
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      let created = 0;
      let merged = 0;
      let failed = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const parts = buf.split("\n\n");
        buf = parts.pop() ?? "";
        for (const part of parts) {
          if (!part.startsWith("data: ")) continue;
          const evt = JSON.parse(part.slice(6));
          if (evt.type === "progress") {
            // 动态剩余时间：用已观测吞吐（并发已隐含在内）× 剩余导师数
            const elapsed = (Date.now() - startedAt) / 1000;
            const etaSec =
              evt.done < evt.total ? Math.ceil((elapsed / evt.done) * (evt.total - evt.done)) : null;
            setProgress({ done: evt.done, total: evt.total, etaSec });
          } else if (evt.type === "end") {
            created = evt.created;
            merged = evt.merged;
            failed = evt.failed;
          }
        }
      }
      const n = created + merged;
      if (failed > 0) {
        toast.error(`分析完成，但 ${failed} 位导师失败，可重试`);
      } else if (n > 0) {
        toast.success(`已生成 ${created} 条草稿${merged ? `、合并更新 ${merged} 条` : ""}`);
      } else {
        toast.success("没有提取到需要更新的内容");
      }
      // 主页面刷新列表并弹出草稿确认面板
      window.dispatchEvent(new CustomEvent("advisors:ai-analyzed", { detail: { created: n } }));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  return (
    <div className="shrink-0 px-3 pb-3">
      <div className="rounded-xl bg-white p-2.5 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
        {/* 标题行 */}
        <div className="mb-1 flex items-center gap-2 px-1 pt-0.5">
          <IconSpark className="size-[18px] text-neutral-800" />
          <span className="text-[15px] font-semibold text-content-emphasis">AI 助手</span>
        </div>

        {/* 可点击统计行：未分析来信 → 主界面切到只看未分析（不弹框）；待确认草稿 → 打开草稿面板 */}
        <FooterAction
          label="未分析来信"
          count={unanalyzed}
          tone="red"
          disabled={unanalyzed === 0 || busy}
          onClick={() => window.dispatchEvent(new CustomEvent("advisors:unanalyzed"))}
        />
        <FooterAction
          label="待确认草稿"
          count={pending}
          tone="blue"
          disabled={pending === 0}
          onClick={() => window.dispatchEvent(new CustomEvent("advisors:ai-drafts"))}
        />

        {/* 分析 CTA：dub 同款黑色通栏；分析中显示进度条与已处理数 */}
        <button
          onClick={() => setConfirmOpen(true)}
          disabled={unanalyzed === 0 || busy}
          className="relative mt-1.5 flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 overflow-hidden rounded-lg bg-neutral-900 text-[13px] font-medium text-white transition-colors hover:bg-neutral-800 disabled:cursor-default disabled:bg-neutral-200 disabled:text-neutral-400"
        >
          {progress ? (
            <span
              className="absolute inset-y-0 left-0 bg-neutral-600 transition-all duration-300"
              style={{ width: `${Math.round((progress.done / Math.max(progress.total, 1)) * 100)}%` }}
            />
          ) : null}
          <span className="relative flex items-center gap-1.5">
            {busy ? <Loader2 size={13} className="animate-spin" /> : null}
            {progress
              ? `分析中 ${progress.done}/${progress.total}${
                  progress.etaSec && progress.etaSec > 2 ? ` · 约剩 ${fmtDur(progress.etaSec)}` : ""
                }`
              : unanalyzed > 0
                ? `分析 ${unanalyzed} 封来信`
                : "暂无待分析来信"}
          </span>
        </button>
      </div>

      {/* 绑定收件邮箱入口 */}
      <button
        onClick={() => setBindOpen(true)}
        title="绑定"
        className="mt-2 flex h-10 w-full cursor-pointer items-center gap-2 rounded-xl border border-neutral-200 bg-white px-3 text-[13px] font-medium text-neutral-700 shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition-colors hover:border-neutral-300 hover:bg-neutral-50"
      >
        <MailPlus size={15} className="text-neutral-500" />
        绑定收件邮箱
        <ChevronRight size={14} className="ml-auto text-neutral-300" />
      </button>

      <MailBind open={bindOpen} onClose={() => setBindOpen(false)} />

      {/* 分析确认弹窗：portal 到 body（侧栏容器 transform 会劫持 fixed 定位） */}
      {confirmOpen ? createPortal(
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-black/25" style={{ animation: "fade-in 160ms ease-out" }} onClick={() => setConfirmOpen(false)} />
          <div
            className="relative w-full max-w-[360px] rounded-xl bg-white p-5 shadow-[0_24px_64px_-24px_rgba(16,24,40,0.4)]"
            style={{ animation: "modal-in 220ms cubic-bezier(0.16, 1, 0.3, 1)" }}
          >
            <div className="text-[14px] font-semibold text-content-emphasis">分析 {unanalyzed} 封未分析来信？</div>
            <p className="mt-1.5 text-[12.5px] leading-5 text-neutral-600">
              AI 将按导师提取职称、研究方向、招生情况与意向建议，生成待确认草稿；确认保存后才会写入导师库。
            </p>
            <p className="mt-1 text-[12.5px] leading-5 text-neutral-500">{etaText ?? "预计约 1–2 分钟。"}</p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                onClick={() => setConfirmOpen(false)}
                className="h-8 rounded-md border border-border-subtle px-3 text-[12px] text-neutral-600 transition-colors hover:border-neutral-300"
              >
                取消
              </button>
              <button
                onClick={() => {
                  setConfirmOpen(false);
                  void analyze();
                }}
                disabled={busy}
                className="flex h-8 items-center gap-1.5 rounded-md bg-neutral-900 px-3.5 text-[12px] font-medium text-white transition-colors hover:bg-neutral-800 disabled:opacity-60"
              >
                {busy ? <Loader2 size={12} className="animate-spin" /> : null}
                开始分析
              </button>
            </div>
          </div>
        </div>,
        document.body,
      ) : null}
    </div>
  );
}
