"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Eye, EyeOff, Loader2, X } from "lucide-react";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { Tip } from "@/components/ui/tooltip";
import { INPUT, type Provider } from "@/features/ai/use-registry";

export function ProviderDrawer({
  mode,
  provider,
  onClose,
  onSaved,
  onChanged,
}: {
  mode: "create" | "edit";
  provider?: Provider;
  onClose: () => void;
  /** create 模式保存成功后回调（关闭 + 刷新） */
  onSaved: () => void | Promise<void>;
  /** edit 模式自动保存成功后回调（刷新列表，不关抽屉） */
  onChanged?: () => void | Promise<void>;
}) {
  const [name, setName] = useState(provider?.name ?? "");
  const [website, setWebsite] = useState(provider?.website ?? "");
  const [baseUrl, setBaseUrl] = useState(provider?.baseUrl ?? "");
  const [apiKey, setApiKey] = useState(provider?.apiKey ?? "");
  const [showKey, setShowKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState("");
  /** 最近一次落库的值：无变化不重复保存（也挡掉 StrictMode 双跑 effect 的假触发） */
  const lastSavedRef = useRef(
    provider
      ? { name: provider.name, website: provider.website, baseUrl: provider.baseUrl, apiKey: provider.apiKey }
      : null,
  );
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const saveNow = useCallback(
    async (v: { name: string; website: string; baseUrl: string; apiKey: string }) => {
      const last = lastSavedRef.current;
      if (
        last &&
        v.name === last.name &&
        v.website === last.website &&
        v.baseUrl === last.baseUrl &&
        v.apiKey === last.apiKey
      ) {
        return;
      }
      // 必填没齐不落库（填齐后下一次防抖会自动补存）
      if (!v.name.trim() || !v.baseUrl.trim() || !v.apiKey.trim()) return;
      setSaving(true);
      const res = await fetch("/api/ai/model-registry", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ providerId: provider!.id, ...v }),
      });
      const data = await res.json().catch(() => ({ ok: false, error: "网络错误" }));
      setSaving(false);
      if (!data.ok) {
        toast.error(data.error ?? "保存失败，请重试");
        return;
      }
      lastSavedRef.current = v;
      setSavedAt(new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" }));
      await onChanged?.();
    },
    [provider, onChanged],
  );

  // 编辑模式：字段变化 800ms 后自动保存（档案页同款防抖）。timer 记进 ref，
  // 关抽屉时若有未落库的防抖挂起，立刻补存（否则关抽屉卸载会连同挂起的保存一起丢）
  useEffect(() => {
    if (mode !== "edit") return;
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      void saveNow({ name, website, baseUrl, apiKey });
    }, 800);
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [mode, name, website, baseUrl, apiKey, saveNow]);

  /** 关闭前把还没落库的改动立刻保存 */
  const close = () => {
    if (mode === "edit" && timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
      void saveNow({ name, website, baseUrl, apiKey });
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[60] flex justify-end" role="dialog" aria-modal="true">
      <div
        className="absolute inset-0 bg-black/25 backdrop-blur-[1px]"
        onClick={close}
        style={{ animation: "fade-in 160ms ease-out" }}
      />
      <aside
        className="relative flex h-full w-full max-w-[460px] flex-col bg-white shadow-[-24px_0_60px_-24px_rgba(16,24,40,0.28)]"
        style={{ animation: "modal-in 220ms cubic-bezier(0.16, 1, 0.3, 1)" }}
      >
        <header className="flex items-center gap-2 border-b border-border-subtle px-4 py-3">
          <div className="min-w-0 flex-1">
            <div className="text-[14px] font-semibold text-content-emphasis">
              {mode === "create" ? "添加服务商" : "编辑服务商"}
            </div>
            <div className="truncate text-[11.5px] text-neutral-400">
              {provider ? provider.baseUrl || "未填接口地址" : "一个接口地址 + 一把密钥，往里挂多条模型"}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Tip label="关闭">
              <button
                onClick={close}
                aria-label="关闭"
                className="flex size-7 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-800"
              >
                <X size={15} />
              </button>
            </Tip>
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          <div className="flex flex-col gap-4">
            <label className="flex flex-col gap-1.5">
              <span className="text-[12.5px] font-medium text-neutral-600">
                名称 <span className="text-red-500">*</span>
              </span>
              <input
                className={INPUT}
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoFocus
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-[12.5px] font-medium text-neutral-600">官网链接</span>
              <input
                className={INPUT}
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-[12.5px] font-medium text-neutral-600">
                API Key <span className="text-red-500">*</span>
              </span>
              <div className="relative">
                <input
                  className={cn(INPUT, "pr-9")}
                  type={showKey ? "text" : "password"}
                  autoComplete="off"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                />
                <Tip label={showKey ? "隐藏" : "显示"}>
                  <button
                    type="button"
                    onClick={() => setShowKey((v) => !v)}
                    aria-label={showKey ? "隐藏" : "显示"}
                    className="absolute right-2 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded text-neutral-400 transition-colors hover:text-neutral-700"
                  >
                    {showKey ? <EyeOff size={13} /> : <Eye size={13} />}
                  </button>
                </Tip>
              </div>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-[12.5px] font-medium text-neutral-600">
                API 请求地址 <span className="text-red-500">*</span>
              </span>
              <input
                className={INPUT}
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
              />
            </label>
          </div>
        </div>

        {/* 编辑模式：自动保存状态行；新建模式：显式保存 */}
        {mode === "edit" ? (
          <div className="border-t border-border-subtle px-4 py-2.5 text-[11.5px] text-neutral-400">
            {saving ? "保存中…" : savedAt ? `已保存 ${savedAt}` : ""}
          </div>
        ) : (
          <footer className="flex justify-end gap-2 border-t border-border-subtle px-4 py-3">
            <button
              onClick={onClose}
              className="h-8 rounded-md border border-border-subtle px-3 text-[12px] text-neutral-600 transition-colors hover:border-neutral-300"
            >
              取消
            </button>
            <button
              onClick={() => void save()}
              disabled={saving || !name.trim()}
              className="flex h-8 items-center gap-1.5 rounded-md bg-neutral-900 px-3.5 text-[12px] font-medium text-white transition-colors hover:bg-neutral-800 disabled:opacity-60"
            >
              {saving ? <Loader2 size={12} className="animate-spin" /> : null}
              保存
            </button>
          </footer>
        )}
      </aside>
    </div>
  );

  async function save() {
    if (saving) return;
    if (!name.trim() || !baseUrl.trim() || !apiKey.trim()) {
      toast.error("名称、API Key、API 请求地址必填");
      return;
    }
    setSaving(true);
    const res = await fetch("/api/ai/model-registry", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider: true, name, website, baseUrl, apiKey }),
    });
    const data = await res.json().catch(() => ({ ok: false, error: "网络错误" }));
    setSaving(false);
    if (!data.ok) {
      toast.error(data.error ?? "保存失败，请重试");
      return;
    }
    toast.success(`已添加 ${data.provider.name}`);
    await onSaved();
  }
}
