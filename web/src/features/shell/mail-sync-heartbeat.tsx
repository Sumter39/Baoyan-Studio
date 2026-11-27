"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/lib/toast";

/** 全局邮件心跳：网站开着就活——挂载先拉一次，之后每 5 分钟同步所有已绑定邮箱
 *  （收件箱 + 已发送，双向）。拉到新邮件 toast 提示、广播 mail:synced 并刷新角标计数。
 *  往来信面板不再自带定时器，监听 mail:synced 刷新当前对话。 */
export function MailSyncHeartbeat() {
  const router = useRouter();
  const syncing = useRef(false);

  useEffect(() => {
    /** 是否已绑定邮箱；false 时每轮轻量复查（绑定流程在面板里，不经过这里） */
    let bound: boolean | null = null;

    const sync = async () => {
      if (syncing.current) return;
      // 多标签页互让：4 分钟内别的标签刚同步过就跳过
      if (Date.now() - Number(localStorage.getItem("mail-sync-at") ?? 0) < 4 * 60 * 1000) return;
      syncing.current = true;
      try {
        const res = await fetch("/api/mail/sync", { method: "POST" });
        const data = await res.json().catch(() => null);
        if (!data) return;
        if (data.ok) {
          localStorage.setItem("mail-sync-at", String(Date.now()));
          const added = data.results.reduce((n: number, r: { added: number }) => n + r.added, 0);
          if (added > 0) {
            toast.success(`同步到 ${added} 封新邮件`);
            window.dispatchEvent(new CustomEvent("mail:synced", { detail: { added } }));
            router.refresh();
          }
        } else if (data.error === "尚未绑定邮箱") {
          bound = false;
        } else {
          console.warn("[mail-sync]", data.error ?? data.results?.[0]?.error);
        }
      } catch {
        // 心跳失败不阻断页面，下一轮再试
      } finally {
        syncing.current = false;
      }
    };

    const tick = async () => {
      if (bound === false) {
        const r = await fetch("/api/mail/account")
          .then((x) => x.json())
          .catch(() => null);
        bound = !!r?.ok && r.accounts.length > 0;
        if (!bound) return;
      }
      await sync();
    };

    void tick();
    const timer = setInterval(() => void tick(), 5 * 60 * 1000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return null;
}
