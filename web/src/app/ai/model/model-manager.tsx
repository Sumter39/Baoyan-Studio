"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ChevronDown,
  Eye,
  EyeOff,
  GripVertical,
  KeyRound,
  Loader2,
  Pencil,
  Plug,
  Plus,
  Search,
  SquarePlus,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { toast } from "@/lib/toast";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dropdown } from "@/components/ui/dropdown";
import { AI_FEATURE_COLORS, AI_FEATURE_LABELS } from "@/lib/ai-features";
import { useCardDrag } from "@/lib/use-card-drag";
import { cn } from "@/lib/utils";

type Provider = {
  id: number;
  name: string;
  website: string;
  baseUrl: string;
  /** 明文（GET 时解密回传，编辑抽屉直接回填显示） */
  apiKey: string;
  keyMasked: string;
  createdAt: string;
};

type Entry = {
  id: number;
  model: string;
  providerId: number;
  createdAt: string;
};

const INPUT =
  "h-9 w-full rounded-lg border border-border-subtle bg-white px-2.5 text-[13px] text-content-default outline-none transition-colors placeholder:text-neutral-300 focus:border-neutral-400";

/** 头像底色：按服务商名稳定取色（同站同色，不同站错开） */
const AVATAR_TINTS = [
  "bg-blue-100 text-blue-600",
  "bg-emerald-100 text-emerald-600",
  "bg-violet-100 text-violet-600",
  "bg-amber-100 text-amber-600",
  "bg-rose-100 text-rose-600",
  "bg-cyan-100 text-cyan-600",
];
const avatarTint = (seed: string) => {
  let h = 0;
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return AVATAR_TINTS[h % AVATAR_TINTS.length];
};

/** 功能徽标：用功能色系（与统计页同源） */
const FEATURE_CHIP: Record<string, string> = {
  "advisor-analyze": "bg-emerald-50 text-emerald-700",
  "statement-doc": "bg-violet-50 text-violet-700",
  test: "bg-amber-50 text-amber-700",
};

/**
 * 模型管理（cc-switch 式分组卡片）：服务商 = 分组（组头可编辑：名称 / 官网链接 / API Key / API 请求地址，
 * 组头可拖动排序，组头 + 号就地选模型添加），组内子类 = 模型条目（完整 id 即其身份，行内可删除）。
 * 模型条目没有编辑抽屉——选错就删了重加。指派哪个功能用哪条模型在「模型指派」页。
 */
export function ModelManager() {
  const [loading, setLoading] = useState(true);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [assignment, setAssignment] = useState<Record<string, number | null>>({});
  const [query, setQuery] = useState("");
  /** 收起的服务商分组（默认全展开） */
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());

  const load = async () => {
    const res = await fetch("/api/ai/model-registry")
      .then((r) => r.json())
      .catch(() => ({ ok: false }));
    if (res.ok) {
      setProviders(res.providers);
      setEntries(res.entries);
      setAssignment(res.assignment);
    }
    setLoading(false);
  };

  useEffect(() => {
    void load();
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return entries;
    const providerNameById = new Map(providers.map((p) => [p.id, p.name]));
    return entries.filter((e) =>
      `${e.model} ${providerNameById.get(e.providerId) ?? ""}`.toLowerCase().includes(q),
    );
  }, [entries, providers, query]);

  const featuresOf = (id: number) =>
    Object.entries(assignment)
      .filter(([k, v]) => v === id && k !== "test")
      .map(([k]) => AI_FEATURE_LABELS[k] ?? k);

  /** 分组 = 服务商（按拖动顺序），条目必属一个服务商 */
  const groups = useMemo<{ key: string; provider: Provider; items: Entry[] }[]>(() => {
    const list: { key: string; provider: Provider; items: Entry[] }[] = providers.map((p) => ({
      key: String(p.id),
      provider: p,
      items: filtered.filter((e) => e.providerId === p.id),
    }));
    return list;
  }, [providers, filtered]);

  /** 组头拖动排序（经历库同一套指针拖拽） */
  const groupDrag = useCardDrag({
    keys: groups.map((g) => g.key),
    onPersist: (ordered) => {
      const ids = ordered.map(Number);
      setProviders((prev) => {
        const map = new Map(prev.map((p) => [String(p.id), p]));
        const next = ordered.map((k) => map.get(k)).filter(Boolean) as Provider[];
        return next.concat(prev.filter((p) => !ordered.includes(String(p.id))));
      });
      fetch("/api/reorder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "aiProvider", ids }),
      })
        .then((r) => r.json())
        .then((j) => {
          if (!j.ok) throw new Error(j.error ?? "保存失败");
        })
        .catch(() => {
          toast.error("排序保存失败");
          void load();
        });
    },
  });

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-20 text-[13px] text-neutral-400">
        <Loader2 size={14} className="animate-spin" /> 加载中…
      </div>
    );
  }

  return (
    <section>
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 px-1">
        <h2 className="text-[15px] font-semibold text-content-emphasis">模型清单</h2>
        <span className="text-[12px] tabular-nums text-neutral-400">
          {new Set(filtered.map((e) => e.providerId)).size} 个服务商（{filtered.length} 个模型）
        </span>
        <div className="relative ml-auto">
          <Search
            size={12}
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-neutral-400"
          />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索模型 / 服务商"
            className="h-8 w-[260px] rounded-lg border border-border-subtle bg-white pl-7 pr-2 text-[12px] text-content-default outline-none transition-colors placeholder:text-neutral-300 hover:border-neutral-300 focus:border-neutral-400"
          />
        </div>
        <AddProviderButton onDone={load} />
      </div>

      {providers.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-neutral-200 bg-white py-14 text-center">
          <SquarePlus size={18} className="text-neutral-300" />
          <span className="text-[13px] text-neutral-500">还没有配置服务商</span>
          <span className="text-[11.5px] text-neutral-400">
            点右上「添加服务商」：填名称、API 请求地址与 API Key，再往里添加模型
          </span>
        </div>
      ) : (
        <div className="flex flex-col gap-4" ref={groupDrag.listRef}>
          {groupDrag.ordered.map((key) => {
            const g = groups.find((x) => x.key === key);
            if (!g) return null;
            const p = g.provider;
            const isCollapsed = collapsed.has(g.key);
            const active = groupDrag.isActive(key);
            const groupKey = p.keyMasked ?? "";
            return (
              <Fragment key={key}>
                <div
                  ref={groupDrag.setCardEl(key)}
                  data-drag-card
                  data-key={key}
                  className={cn(
                    "relative overflow-hidden rounded-xl border border-border-subtle bg-white transition-shadow duration-300 hover:shadow-[0_12px_32px_-20px_rgba(16,24,40,0.25)]",
                    active && "z-50 cursor-grabbing shadow-xl ring-1 ring-black/10",
                  )}
                  style={
                    active
                      ? { position: "fixed", width: groupDrag.width, left: 0, top: 0, willChange: "transform" }
                      : undefined
                  }
                >
                  {/* 组头：把手 + 彩色头像 + 名称 + 接口链接 + 元信息 + 添加/编辑/折叠 */}
                  <div className="group/head flex items-center gap-3 px-4 py-3">
                    <span
                      onPointerDown={(ev) => groupDrag.onHandlePointerDown(ev, key)}
                      style={{ touchAction: "none" }}
                      title="拖动排序"
                      className="flex w-5 shrink-0 cursor-grab items-center justify-center text-neutral-300 transition-colors hover:text-neutral-600 active:cursor-grabbing"
                    >
                      <GripVertical size={14} />
                    </span>
                    <span
                      className={cn(
                        "flex size-9 shrink-0 items-center justify-center rounded-[10px] text-[15px] font-semibold",
                        avatarTint(p.name),
                      )}
                    >
                      {p.name.slice(0, 1).toUpperCase()}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[14px] font-semibold leading-5 text-content-emphasis">
                        {p.name}
                      </div>
                      <div className="mt-px truncate text-[12px] leading-4 text-blue-600/80" title={p.baseUrl}>
                        {p.baseUrl}
                      </div>
                    </div>
                    <span className="hidden shrink-0 items-center gap-2.5 text-[11.5px] text-neutral-400 md:flex">
                      <span className="tabular-nums">{g.items.length} 个模型</span>
                      <span className="h-3 w-px bg-neutral-200" />
                      {groupKey ? (
                        <span className="flex items-center gap-1 tabular-nums">
                          <KeyRound size={11} className="text-neutral-300" />
                          {groupKey}
                        </span>
                      ) : (
                        <span className="text-neutral-300">未设密钥</span>
                      )}
                    </span>
                    <div className="flex shrink-0 items-center gap-0.5">
                      <AddModelPopover provider={p} existing={g.items.map((e) => e.model)} onDone={load} />
                      <ProviderActions provider={p} onDone={load} />
                    </div>
                    <button
                      onClick={() =>
                        setCollapsed((prev) => {
                          const next = new Set(prev);
                          if (next.has(g.key)) next.delete(g.key);
                          else next.add(g.key);
                          return next;
                        })
                      }
                      title={isCollapsed ? "展开" : "收起"}
                      className="flex size-6 shrink-0 items-center justify-center rounded text-neutral-300 transition-colors hover:bg-neutral-100 hover:text-neutral-600"
                    >
                      <ChevronDown
                        size={14}
                        className={cn("transition-transform duration-200", isCollapsed && "-rotate-90")}
                      />
                    </button>
                  </div>

                  {/* 子类：该服务商下的模型（完整 id 即其身份），行内可删除 */}
                  {!isCollapsed ? (
                    <div className="border-t border-border-subtle/60">
                      {g.items.length === 0 ? (
                        <div className="px-[60px] py-3 text-[12px] text-neutral-400">
                          还没有模型，悬停组头点「+」从该服务商挑一个
                        </div>
                      ) : (
                        g.items.map((e) => {
                          const badges = featuresOf(e.id);
                          return (
                            <div
                              key={e.id}
                              className="group flex items-center gap-3 border-b border-neutral-100 py-2 pl-[60px] pr-4 transition-colors last:border-b-0 hover:bg-neutral-50/70"
                            >
                              <span
                                className="min-w-0 flex-1 truncate text-[13px] text-content-emphasis"
                                title={e.model}
                              >
                                {e.model}
                              </span>
                                <span className="flex shrink-0 items-center justify-end gap-1 whitespace-nowrap">
                                  {badges.map((label) => {
                                    const key =
                                      Object.keys(AI_FEATURE_LABELS).find(
                                        (k) => AI_FEATURE_LABELS[k] === label,
                                      ) ?? "";
                                    return (
                                      <span
                                        key={label}
                                        className={cn(
                                          "flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-medium",
                                          FEATURE_CHIP[key],
                                        )}
                                      >
                                        <span
                                          className="size-1.5 rounded-full"
                                          style={{ backgroundColor: AI_FEATURE_COLORS[key] }}
                                        />
                                        {label}
                                      </span>
                                    );
                                  })}
                                </span>
                              {/* 行操作：连通测试 / 删除（常显） */}
                              <div className="ml-auto flex shrink-0 items-center gap-0.5">
                                <RowActions
                                  entry={e}
                                  providerName={providers.find((p) => p.id === e.providerId)?.name ?? ""}
                                  onDone={load}
                                />
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  ) : null}
                </div>
                {active ? (
                  <div
                    aria-hidden
                    data-drag-placeholder
                    style={{ height: groupDrag.height }}
                    className="my-2 rounded-lg border-2 border-dashed border-border-subtle bg-neutral-50/60"
                  />
                ) : null}
              </Fragment>
            );
          })}
        </div>
      )}
    </section>
  );
}

/** 子行操作：连通测试（对该模型发最小请求，不计 token）+ 删除（确认弹窗） */
function RowActions({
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
    toast.success(`连通正常 · 延迟 ${res.latencyMs}ms · ${res.tokens} tokens`);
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
      res.unassigned?.length
        ? `已删除 ${providerName}/${entry.model}，${res.unassigned.map((f: string) => AI_FEATURE_LABELS[f]).join("、")} 取消指派`
        : `已删除 ${providerName}/${entry.model}`,
    );
    await onDone();
  };

  return (
    <>
      <button
        onClick={() => void testModel()}
        disabled={testing}
        title="连通测试"
        className="flex size-7 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-800 disabled:opacity-60"
      >
        {testing ? <Loader2 size={12} className="animate-spin" /> : <Zap size={12} />}
      </button>
      <button
        onClick={() => setConfirmOpen(true)}
        title="删除"
        className="flex size-7 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-red-50 hover:text-red-600"
      >
        <Trash2 size={12} />
      </button>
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
function ProviderActions({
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
      <button
        onClick={() => setEditOpen(true)}
        title="编辑"
        className="flex size-7 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-800"
      >
        <Pencil size={12} />
      </button>
      <button
        onClick={() => void testProvider()}
        disabled={testing}
        title="测试连通"
        className="flex size-7 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-800 disabled:opacity-60"
      >
        {testing ? <Loader2 size={12} className="animate-spin" /> : <Plug size={12} />}
      </button>
      <button
        onClick={() => setConfirmOpen(true)}
        title="删除"
        className="flex size-7 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-red-50 hover:text-red-600"
      >
        <Trash2 size={12} />
      </button>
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

/** 「添加服务商」描边按钮 → 右侧抽屉 */
function AddProviderButton({ onDone }: { onDone: () => void | Promise<void> }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="flex h-8 items-center gap-1.5 rounded-lg border border-border-subtle bg-white px-3 text-[12.5px] text-neutral-700 transition-colors hover:border-neutral-300 hover:text-content-emphasis"
      >
        <Plus size={13} /> 添加服务商
      </button>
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
function AddModelPopover({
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
      <button
        ref={btnRef}
        onClick={openPanel}
        title="添加模型"
        className="flex size-7 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-800"
      >
        <Plus size={13} />
      </button>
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
                  <button
                    onClick={() => setOpen(false)}
                    title="关闭"
                    className="flex size-5 items-center justify-center rounded text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-800"
                  >
                    <X size={12} />
                  </button>
                </div>
                {models === null ? (
                  <div className="flex h-9 items-center gap-2 rounded-lg border border-border-subtle px-2.5 text-[12px] text-neutral-400">
                    {error ? (
                      <span className="min-w-0 flex-1 truncate text-red-600">{error}</span>
                    ) : (
                      <>
                        <Loader2 size={12} className="animate-spin" /> 正在拉取模型列表…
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
function ProviderDrawer({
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
  const valuesRef = useRef({ name, website, baseUrl, apiKey });
  valuesRef.current = { name, website, baseUrl, apiKey };
  /** 最近一次落库的值：无变化不重复保存（也挡掉 StrictMode 双跑 effect 的假触发） */
  const lastSavedRef = useRef(
    provider
      ? { name: provider.name, website: provider.website, baseUrl: provider.baseUrl, apiKey: provider.apiKey }
      : null,
  );
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const saveNow = async () => {
    const v = valuesRef.current;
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
  };

  // 编辑模式：字段变化 800ms 后自动保存（档案页同款防抖）
  useEffect(() => {
    if (mode !== "edit") return;
    const t = setTimeout(() => void saveNow(), 800);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, website, baseUrl, apiKey]);

  /** 关闭前把还没落库的改动立刻保存 */
  const close = () => {
    if (mode === "edit" && timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
      void saveNow();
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
            <button
              onClick={close}
              title="关闭"
              className="flex size-7 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-800"
            >
              <X size={15} />
            </button>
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
                <button
                  type="button"
                  onClick={() => setShowKey((v) => !v)}
                  title={showKey ? "隐藏" : "显示"}
                  className="absolute right-2 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded text-neutral-400 transition-colors hover:text-neutral-700"
                >
                  {showKey ? <EyeOff size={13} /> : <Eye size={13} />}
                </button>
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
