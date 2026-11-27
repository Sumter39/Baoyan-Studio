"use client";

import { Tip } from "@/components/ui/tooltip";
import { useEffect, useRef, useState } from "react";
import { Loader2, MailPlus, Pencil, RefreshCw, X } from "lucide-react";
import { toast } from "@/lib/toast";
import { MailBind } from "@/components/mail-bind";
import { FilePreview } from "@/components/preview";
import { MailCompose } from "@/features/advisors/mail/compose";
import { MailThread } from "@/features/advisors/mail/thread";
import { Avatar, type MailMsg } from "@/components/mail-body";
import type { AdvisorRow } from "@/lib/advisors";

/** 导师往来邮件对话面板：页面右侧原位固定栏，不是抽屉。头部/同步在此，对话流与撰写卡各自成件 */
export function MailPanel({
  advisor,
  onEdit,
  onClose,
  /** 同步可能推进导师意向（已发信→待确认），通知列表刷新 */
  onChanged,
  /** AI 文书「放进发送框」带来的草稿：挂载时注入主题与正文 */
  initialDraft,
}: {
  advisor: AdvisorRow;
  onEdit: () => void;
  onClose: () => void;
  /** 同步可能推进导师意向（已发信→待确认），通知列表刷新 */
  onChanged?: () => void;
  initialDraft?: { advisorId: number; subject: string; body: string; html?: string } | null;
}) {
  const [mails, setMails] = useState<MailMsg[] | null>(null);
  const advisorIdRef = useRef<number | null>(advisor.id);
  const loadSeqRef = useRef(0);
  const [hasAccount, setHasAccount] = useState<boolean | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [bindOpen, setBindOpen] = useState(false);
  const [previewAtt, setPreviewAtt] = useState<{
    mailId: number;
    index: number;
    name: string;
    ext: string;
    size: number;
  } | null>(null);

  const load = async () => {
    const id = advisor.id;
    if (advisorIdRef.current !== id) return;
    const seq = ++loadSeqRef.current;
    try {
      const res = await fetch(`/api/mail/messages?advisorId=${id}`);
      const data = res.ok ? await res.json().catch(() => null) : null;
      if (advisorIdRef.current !== id || loadSeqRef.current !== seq) return;
      setMails(data?.ok ? data.mails : []);
    } catch {
      if (advisorIdRef.current === id && loadSeqRef.current === seq) setMails([]);
    }
  };

  useEffect(() => {
    advisorIdRef.current = advisor.id;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 切换导师时清空旧对话
    setMails(null);
    void load();
    return () => {
      advisorIdRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [advisor.id]);

  useEffect(() => {
    let alive = true;
    void fetch("/api/mail/account")
      .then(async (r) => (r.ok ? r.json().catch(() => null) : null))
      .then((res) => {
        if (alive) setHasAccount(Boolean(res?.ok && res.accounts.length > 0));
      })
      .catch(() => {
        if (alive) setHasAccount(false);
      });
    return () => {
      alive = false;
    };
  }, [bindOpen]);

  const sync = async () => {
    setSyncing(true);
    const res = await fetch("/api/mail/sync", { method: "POST" })
      .then((r) => r.json())
      .catch(() => ({ ok: false, error: "网络错误" }));
    setSyncing(false);
    if (res.ok) {
      const added = res.results.reduce((n: number, r: { added: number }) => n + r.added, 0);
      toast.success(added ? `同步到 ${added} 封新邮件` : "已是最新");
    } else {
      toast.error(res.error ?? res.results?.[0]?.error ?? "同步失败");
    }
    onChanged?.();
    void load();
  };

  // 全局心跳（MailSyncHeartbeat）每 5 分钟同步一次，拉到新邮件广播 mail:synced；
  // 这里只负责刷新当前对话列表，手动同步仍走上方刷新按钮
  useEffect(() => {
    const onSynced = () => void load();
    window.addEventListener("mail:synced", onSynced);
    return () => window.removeEventListener("mail:synced", onSynced);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [advisor.id]);

  return (
    <>
      <MailBind open={bindOpen} onClose={() => setBindOpen(false)} />
      {previewAtt ? (
        <FilePreview
          file={previewAtt}
          url={(download) =>
            `/api/mail/attachment?id=${previewAtt.mailId}&i=${previewAtt.index}${download ? "&dl=1" : ""}`
          }
          onClose={() => setPreviewAtt(null)}
        />
      ) : null}
      <aside className="flex h-full w-full shrink-0 flex-col overflow-hidden rounded-xl border border-black/[0.06] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
        {/* 头部：微信式身份栏 */}
        <header className="flex items-center gap-3 border-b border-border-subtle px-4 py-3">
          <Avatar name={advisor.name} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[14px] font-semibold text-content-emphasis">
              {advisor.name}
              {advisor.title ? (
                <span className="ml-1.5 text-[11.5px] font-normal text-neutral-400">{advisor.title}</span>
              ) : null}
            </div>
            <div className="truncate text-[11px] text-neutral-400">
              {[advisor.school, advisor.college].filter(Boolean).join(" · ")}
              {advisor.field ? <span className="text-neutral-300">｜{advisor.field}</span> : null}
            </div>
          </div>
          <Tip label={hasAccount ? "检查新邮件" : "先绑定邮箱"}>
            <button
              onClick={() => void sync()}
              disabled={syncing || !hasAccount}
              className="flex size-7 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-800 disabled:opacity-40"
            >
              {syncing ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
            </button>
          </Tip>
          <Tip label="编辑资料">
            <button
              onClick={onEdit}
              className="flex size-7 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-800"
            >
              <Pencil size={13} />
            </button>
          </Tip>
          <Tip label="关闭">
            <button
              onClick={onClose}
              className="flex size-7 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-800"
            >
              <X size={15} />
            </button>
          </Tip>
        </header>

        {/* 同步行 */}
        <div className="flex items-center gap-2 border-b border-neutral-100 px-4 py-1.5">
          <span className="flex-1 font-mono text-[11px] text-neutral-400">{advisor.email || "未存邮箱"}</span>
          {mails?.length ? <span className="text-[11px] text-neutral-300">{mails.length} 封往来</span> : null}
          {!hasAccount ? (
            <button
              onClick={() => setBindOpen(true)}
              className="flex h-6 items-center gap-1 rounded-md bg-neutral-900 px-2 text-[11px] font-medium text-white transition-colors hover:bg-neutral-800"
            >
              <MailPlus size={10} />
              绑定邮箱
            </button>
          ) : null}
        </div>

        <MailThread
          advisor={advisor}
          mails={mails}
          hasAccount={hasAccount}
          onOpenBind={() => setBindOpen(true)}
          onPreviewAtt={setPreviewAtt}
        />

        {hasAccount && advisor.email ? (
          <MailCompose
            advisor={advisor}
            initialDraft={initialDraft ?? null}
            onSent={() => {
              onChanged?.();
              void load();
            }}
          />
        ) : null}
      </aside>
    </>
  );
}
