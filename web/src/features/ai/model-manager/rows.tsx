"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, Pencil, Plug, Plus, Trash2, X, Zap } from "lucide-react";
import { toast } from "@/lib/toast";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ShimmerButton } from "@/components/ui/shimmer-button";
import { Tip } from "@/components/ui/tooltip";
import { Dropdown } from "@/components/ui/dropdown";
import { AI_FEATURE_LABELS } from "@/lib/ai/features";
import { type Entry, type Provider } from "@/features/ai/use-registry";
import { ProviderDrawer } from "@/features/ai/model-manager/drawer";

/** 子行操作：连通测试（对该模型发最小请求，不计 token）+ 删除（确认弹窗） */
export function RowActions({
  entry,
  providerName,
  onDone,
}: {
  entry: Entry;
  providerName: string;
  onDone: () => void | Promise<void>;
}) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);

  /** 连通测试：对该模型发一条最小请求 */
  const testModel = async () => {
    setTesting(true);
    const res = await fetch("/api/ai/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ entryId: entry.id }),
    })
      .then((r) => r.json())
      .catch(() => ({ ok: false, error: "网络错误" }));
    setTesting(false);
    if (!res.ok) {
      toast.error(res.error ?? "连接失败");
      return;
    }
    toast.success(`连通正常 · ${res.latencyMs}ms · ${res.tokens} Token`);
  };

  const remove = async () => {
    setBusy(true);
    const res = await fetch(`/api/ai/model-registry?id=${entry.id}`, { method: "DELETE" })
      .then((r) => r.json())
      .catch(() => ({ ok: false, error: "网络错误" }));
    setBusy(false);
    setConfirmOpen(false);
    if (!res.ok) {
      toast.error(res.error ?? "删除失败，请重试");
      return;
    }
    toast.success(
      res.unassigned.length
        ? `已删除 ${providerName}/${entry.model}，${res.unassigned.map((f: string) => AI_FEATURE_LABELS[f]).join("、")} 取消指派`
        : `已删除 ${providerName}/${entry.model}`,
    );
    await onDone();
  };

  return (
    <>
      <Tip label="连通测试">
        <button
          onClick={() => void testModel()}
          disabled={testing}
          aria-label="连通测试"
          className="flex size-8 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-800 disabled:opacity-60"
        >
          {testing ? <Loader2 size={14} className="animate-spin" /> : <Zap size={14} />}
        </button>
      </Tip>
      <Tip label="删除">
        <button
          onClick={() => setConfirmOpen(true)}
          aria-label="删除"
          className="flex size-8 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-red-50 hover:text-red-600"
        >
          <Trash2 size={14} />
        </button>
      </Tip>
      <ConfirmDialog
        open={confirmOpen}
        title={`删除「${providerName}/${entry.model}」？`}
        description="删除后不可恢复；指派给功能的会自动取消指派。"
        busy={busy}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => void remove()}
      />
    </>
  );
}

/** 组头编辑 + 删除：铅笔开抽屉，垃圾桶级联删除（确认弹窗） */
export function ProviderActions({
  provider,
  onDone,
}: {
  provider: Provider;
  onDone: () => void | Promise<void>;
}) {
  const [editOpen, setEditOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);

  /** 测试连通：拉一次该服务商的模型列表验证密钥与地址（不计入 token 统计） */
  const testProvider = async () => {
    setTesting(true);
    const res = await fetch("/api/ai/models", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ providerId: provider.id }),
    })
      .then((r) => r.json())
      .catch(() => ({ ok: false, error: "网络错误" }));
    setTesting(false);
    if (!res.ok) {
      toast.error(res.error ?? "连接失败，请检查密钥与地址");
      return;
    }
    toast.success(`连通正常 · 可拉取 ${res.models.length} 个模型`);
  };

  const remove = async () => {
    setBusy(true);
    const res = await fetch(`/api/ai/model-registry?providerId=${provider.id}`, { method: "DELETE" })
      .then((r) => r.json())
      .catch(() => ({ ok: false, error: "网络错误" }));
    setBusy(false);
    setConfirmOpen(false);
    if (!res.ok) {
      toast.error(res.error ?? "删除失败，请重试");
      return;
    }
    toast.success(
      res.removedModels
        ? `已删除 ${provider.name} 及其 ${res.removedModels} 个模型，相关功能取消指派`
        : `已删除 ${provider.name}`,
    );
    await onDone();
  };

  return (
    <>
      <Tip label="编辑">
        <button
          onClick={() => setEditOpen(true)}
          aria-label="编辑"
          className="flex size-8 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-800"
        >
          <Pencil size={14} />
        </button>
      </Tip>
      <Tip label="测试连通">
        <button
          onClick={() => void testProvider()}
          disabled={testing}
          aria-label="测试连通"
          className="flex size-8 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-800 disabled:opacity-60"
        >
          {testing ? <Loader2 size={14} className="animate-spin" /> : <Plug size={14} />}
        </button>
      </Tip>
      <Tip label="删除">
        <button
          onClick={() => setConfirmOpen(true)}
          aria-label="删除"
          className="flex size-8 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-red-50 hover:text-red-600"
        >
          <Trash2 size={14} />
        </button>
      </Tip>
      {editOpen ? (
        <ProviderDrawer
          mode="edit"
          provider={provider}
          onChanged={onDone}
          onClose={() => setEditOpen(false)}
          onSaved={async () => {
            setEditOpen(false);
            await onDone();
          }}
        />
      ) : null}
      <ConfirmDialog
        open={confirmOpen}
        title={`删除服务商「${provider.name}」？`}
        subtitle={provider.baseUrl || "未填接口地址"}
        description="其下所有模型会一并删除，指派给功能的会自动取消指派。"
        busy={busy}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => void remove()}
      />
    </>
  );
}

/** 「添加服务商」黑色扫光按钮 → 右侧抽屉 */
export function AddProviderButton({ onDone }: { onDone: () => void | Promise<void> }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <ShimmerButton
        onClick={() => setOpen(true)}
        className="h-9 rounded-xl px-3.5 text-[12.5px]"
      >
        <Plus size={14} /> 添加服务商
      </ShimmerButton>
      {open ? (
        <ProviderDrawer
          mode="create"
          onClose={() => setOpen(false)}
          onSaved={async () => {
            setOpen(false);
            await onDone();
          }}
        />
      ) : null}
    </>
  );
}

/** 组头 + 号：就地从该服务商拉取的模型列表里挑一个挂上（同服务商内不重复） */
export function AddModelPopover({
  provider,
  existing,
  onDone,
}: {
  provider: Provider;
  /** 该分组已有的模型 id（列表里排除） */
  existing: string[];
  onDone: () => void | Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<{ top: number; right: number } | null>(null);
  const [models, setModels] = useState<string[] | null>(null);
  const [error, setError] = useState("");
  const btnRef = useRef<HTMLButtonElement>(null);

  const openPanel = () => {
    const r = btnRef.current?.getBoundingClientRect();
    if (r) setAnchor({ top: Math.round(r.bottom + 6), right: Math.round(window.innerWidth - r.right) });
    setOpen(true);
  };

  // 打开时拉一次该服务商的模型列表，排除已添加的
  useEffect(() => {
    if (!open || models !== null) return;
    fetch("/api/ai/models", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ providerId: provider.id }),
    })
      .then((r) => r.json())
      .then((res) => {
        if (res.ok) {
          const have = new Set(existing);
          setModels((res.models as string[]).filter((m) => !have.has(m)));
        } else setError(res.error ?? "模型列表获取失败");
      })
      .catch(() => setError("网络错误，模型列表获取失败"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const add = async (model: string) => {
    const res = await fetch("/api/ai/model-registry", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model, providerId: provider.id }),
    })
      .then((r) => r.json())
      .catch(() => ({ ok: false, error: "网络错误" }));
    if (!res.ok) {
      toast.error(res.error ?? "添加失败，请重试");
      return;
    }
    toast.success(`已添加 ${model}`);
    setOpen(false);
    setModels(null);
    await onDone();
  };

  return (
    <>
      <Tip label="添加模型">
        <button
          ref={btnRef}
          onClick={openPanel}
          aria-label="添加模型"
          className="flex size-8 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-800"
        >
          <Plus size={14} />
        </button>
      </Tip>
      {open && anchor
        ? createPortal(
            <div className="fixed inset-0 z-[70]" onClick={() => setOpen(false)}>
              <div
                className="absolute w-[340px] rounded-xl border border-border-subtle bg-white p-2.5 shadow-[0_12px_40px_-12px_rgba(16,24,40,0.28)]"
                style={{ top: anchor.top, right: anchor.right }}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center gap-2 px-0.5 pb-1.5">
                  <span className="text-[12.5px] font-semibold text-content-emphasis">添加模型</span>
                  <span className="min-w-0 flex-1 truncate text-[10.5px] text-neutral-400">{provider.name}</span>
                  <Tip label="关闭">
                    <button
                      onClick={() => setOpen(false)}
                      aria-label="关闭"
                      className="flex size-5 items-center justify-center rounded text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-800"
                    >
                      <X size={12} />
                    </button>
                  </Tip>
                </div>
                {models === null ? (
                  <div className="flex h-9 items-center gap-2 rounded-lg border border-border-subtle px-2.5 text-[12px] text-neutral-400">
                    {error ? (
                      <span className="min-w-0 flex-1 truncate text-red-600">{error}</span>
                    ) : (
                      <>
                        <Loader2 size={14} className="animate-spin" /> 正在拉取模型列表…
                      </>
                    )}
                  </div>
                ) : models.length === 0 ? (
                  <div className="flex h-9 items-center rounded-lg border border-border-subtle px-2.5 text-[12px] text-neutral-400">
                    该服务商的模型都已添加
                  </div>
                ) : (
                  <Dropdown value="" placeholder="" options={models} searchable onChange={(v) => void add(v)} />
                )}
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

/** 服务商抽屉（组头编辑）：字段改动防抖自动保存；删除在右上角垃圾桶（确认弹窗） */
