"use client";

import { Tip } from "@/components/ui/tooltip";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ExternalLink, Loader2, MailCheck, Plus, Trash2, X } from "lucide-react";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

type Account = { id: number; email: string; lastSyncAt: string | null; mailCount?: number };

/** 按域名给「开启 IMAP + 拿授权码」的深链与要点 */
function providerGuide(email: string) {
  const domain = email.split("@")[1]?.toLowerCase() ?? "";
  if (domain === "qq.com" || domain === "foxmail.com") {
    return {
      name: "QQ 邮箱",
      link: "https://wx.mail.qq.com/list/readtemplate?name=authorize_code.html#/list/authorize",
      linkText: "前往 QQ 邮箱授权码页",
      steps: [
        "登录后按提示验证，进入「授权码管理」",
        "点「生成授权码」，按页面要求完成短信验证",
        "复制生成的 16 位授权码，回到这里粘贴",
      ],
    };
  }
  if (["163.com", "126.com", "yeah.net"].includes(domain)) {
    return {
      name: "网易邮箱",
      link: "https://mail.163.com/",
      linkText: "打开网易邮箱",
      steps: ["设置 → POP3/SMTP/IMAP", "开启 IMAP/SMTP 服务", "按提示新增授权码并复制"],
    };
  }
  return {
    name: domain || "该邮箱",
    link: "",
    linkText: "",
    steps: [
      "在邮箱设置的「账户 / 安全」里找到 IMAP 服务",
      "开启服务并生成授权码（如需短信验证请配合完成）",
      "复制授权码，回到这里粘贴",
    ],
  };
}

type MailBindProps = {
  onClose: () => void;
  /** 绑定/解绑后通知父级（列表会随之刷新） */
  onChanged?: () => void;
};

/** 绑定收件邮箱的向导：账号列表 → 选邮箱 → 拿授权码 → 粘贴验证 */
export function MailBind({ open, ...props }: MailBindProps & { open: boolean }) {
  // 每次打开都是全新向导，关闭即丢弃步骤与输入，不需要在 effect 中回写初始 state。
  return open ? <MailBindDialog {...props} /> : null;
}

function MailBindDialog({ onClose, onChanged }: MailBindProps) {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  /** 待确认解绑的账号（弹窗确认，防误触；解绑只停同步，已同步邮件保留） */
  const [confirming, setConfirming] = useState<Account | null>(null);

  useEffect(() => {
    let alive = true;
    void fetch("/api/mail/account")
      .then((r) => r.json())
      .then((res) => {
        if (alive && res.ok) setAccounts(res.accounts);
      });
    return () => {
      alive = false;
    };
  }, []);

  const guide = providerGuide(email);

  const submit = async () => {
    if (!email.trim() || !code.trim()) return;
    setBusy(true);
    const res = await fetch("/api/mail/account", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: email.trim(), authCode: code.trim() }),
    })
      .then((r) => r.json())
      .catch(() => ({ ok: false, error: "网络错误" }));
    setBusy(false);
    if (res.ok) {
      toast.success("邮箱已绑定");
      setStep(2);
      onChanged?.();
    } else {
      toast.error(res.error ?? "验证失败");
    }
  };

  const unbind = async (account: Account) => {
    // 先乐观移除再发请求：删除即时生效，不再等网络往返
    setAccounts((prev) => prev.filter((a) => a.id !== account.id));
    setConfirming(null);
    await fetch(`/api/mail/account?id=${account.id}`, { method: "DELETE" });
    toast.success(`已解绑 ${account.email}`);
    onChanged?.();
  };

  // 侧栏容器带 transform/translate（成为 fixed 的包含块），必须 portal 到 body 才能全屏居中
  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-black/25" onClick={onClose} style={{ animation: "fade-in 160ms ease-out" }} />
      <div
        className="relative w-full max-w-[420px] rounded-xl bg-white p-5 shadow-[0_24px_64px_-24px_rgba(16,24,40,0.4)]"
        style={{ animation: "modal-in 220ms cubic-bezier(0.16, 1, 0.3, 1)" }}
      >
        <header className="mb-3 flex items-center gap-2">
          <span className="text-[14px] font-semibold text-content-emphasis">绑定收件邮箱</span>
          <button
            onClick={onClose}
            className="ml-auto flex size-7 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-800"
          >
            <X size={15} />
          </button>
        </header>

        {accounts.length > 0 && step === 0 ? (
          <div className="mb-3 flex flex-col gap-1.5">
            {accounts.map((a) => (
              <div key={a.id} className="flex items-center gap-2 rounded-lg border border-border-subtle px-2.5 py-2">
                <MailCheck size={13} className="text-emerald-500" />
                <span className="flex-1 truncate font-mono text-[12px]">{a.email}</span>
                {a.mailCount ? (
                  <span className="text-[11px] tabular-nums text-neutral-400">{a.mailCount} 封</span>
                ) : null}
                <Tip label="解绑">
                  <button
                    onClick={() => setConfirming(a)}
                    className="flex size-6 items-center justify-center rounded text-neutral-300 transition-colors hover:bg-red-50 hover:text-red-500"
                  >
                    <Trash2 size={12} />
                  </button>
                </Tip>
              </div>
            ))}
          </div>
        ) : null}

        {step === 0 ? (
          <div className="flex flex-col gap-2">
            <input
              autoFocus
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="你的邮箱，如 12345@qq.com"
              className="h-9 w-full rounded-md border border-border-subtle px-2.5 text-[13px] outline-none transition-colors placeholder:text-neutral-300 hover:border-neutral-300 focus:border-neutral-400"
            />
            <div className="rounded-lg bg-neutral-50 px-3 py-2.5 text-[12px] leading-5 text-neutral-600">
              <div className="mb-1 font-medium text-neutral-700">三步拿到授权码（一次性，约 1 分钟）</div>
              <ol className="list-decimal space-y-0.5 pl-4">
                {guide.steps.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
              {guide.link ? (
                <a
                  href={guide.link}
                  target="_blank"
                  rel="noreferrer"
                  onClick={() => setStep(1)}
                  className="mt-2 flex h-8 items-center justify-center gap-1 rounded-md bg-neutral-900 text-[12px] font-medium text-white transition-colors hover:bg-neutral-800"
                >
                  {guide.linkText} <ExternalLink size={11} />
                </a>
              ) : (
                <button
                  onClick={() => setStep(1)}
                  className="mt-2 h-8 w-full rounded-md bg-neutral-900 text-[12px] font-medium text-white transition-colors hover:bg-neutral-800"
                >
                  已拿到授权码，继续
                </button>
              )}
            </div>
          </div>
        ) : null}

        {step === 1 ? (
          <div className="flex flex-col gap-2">
            <div className="text-[12px] text-neutral-500">
              邮箱 <span className="font-mono text-neutral-700">{email}</span>
              <button onClick={() => setStep(0)} className="ml-2 text-blue-600 hover:underline">
                改
              </button>
            </div>
            <input
              autoFocus
              value={code}
              onChange={(e) => setCode(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void submit()}
              placeholder="粘贴 16 位授权码"
              className="h-9 w-full rounded-md border border-border-subtle px-2.5 font-mono text-[13px] outline-none transition-colors placeholder:font-sans placeholder:text-neutral-300 hover:border-neutral-300 focus:border-neutral-400"
            />
            <button
              onClick={() => void submit()}
              disabled={busy}
              className="flex h-9 items-center justify-center gap-1.5 rounded-md bg-neutral-900 text-[12.5px] font-medium text-white transition-colors hover:bg-neutral-800 disabled:opacity-60"
            >
              {busy ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
              验证并绑定
            </button>
          </div>
        ) : null}

        {step === 2 ? (
          <div className="flex flex-col items-center gap-2 py-4">
            <MailCheck size={22} className="text-emerald-500" />
            <span className="text-[13px] text-content-emphasis">{email} 绑定成功</span>
            <span className="text-[11.5px] text-neutral-400">往来的套磁邮件会自动同步到对应导师名下</span>
            <button
              onClick={onClose}
              className="mt-1 h-8 rounded-md bg-neutral-900 px-4 text-[12.5px] font-medium text-white transition-colors hover:bg-neutral-800"
            >
              完成
            </button>
          </div>
        ) : null}

        {step === 0 && accounts.length > 0 ? (
          <button
            onClick={onClose}
            className={cn(
              "mt-3 h-8 w-full rounded-md border border-border-subtle text-[12px] text-neutral-500 transition-colors hover:border-neutral-300",
            )}
          >
            完成
          </button>
        ) : null}

        {/* 解绑确认弹窗：只停止同步，已同步的往来邮件保留 */}
        {confirming ? (
          <div
            className="absolute inset-0 z-10 flex items-center justify-center rounded-xl bg-black/30 p-5"
            style={{ animation: "fade-in 160ms ease-out" }}
          >
            <div
              className="w-full max-w-[320px] rounded-xl bg-white p-4 shadow-[0_24px_64px_-24px_rgba(16,24,40,0.4)]"
              style={{ animation: "modal-in 220ms cubic-bezier(0.16, 1, 0.3, 1)" }}
            >
              <div className="text-[13.5px] font-semibold text-content-emphasis">解绑 {confirming.email}？</div>
              <p className="mt-1.5 text-[12px] leading-5 text-neutral-600">
                {confirming.mailCount
                  ? `将停止自动同步；已同步的 ${confirming.mailCount} 封往来邮件会保留，可随时重新绑定。`
                  : "解绑后将停止自动同步该邮箱。"}
              </p>
              <div className="mt-3 flex justify-end gap-2">
                <button
                  onClick={() => setConfirming(null)}
                  className="h-8 rounded-md border border-border-subtle px-3 text-[12px] text-neutral-600 transition-colors hover:border-neutral-300"
                >
                  取消
                </button>
                <button
                  onClick={() => void unbind(confirming)}
                  className="h-8 rounded-md bg-red-600 px-3 text-[12px] font-medium text-white transition-colors hover:bg-red-700"
                >
                  确认解绑
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
