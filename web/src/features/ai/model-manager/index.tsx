"use client";

import { Fragment, useMemo, useState } from "react";
import {
  ChevronDown,
  GripVertical,
  KeyRound,
  Loader2,
  Search,
  SquarePlus,
} from "lucide-react";
import { AI_FEATURE_COLORS, AI_FEATURE_GROUPS, AI_FEATURE_LABELS } from "@/lib/ai/features";
import { reorderRows } from "@/lib/reorder";
import { useCardDrag } from "@/hooks/use-card-drag";
import { cn } from "@/lib/utils";
import { OverflowTip } from "@/components/ui/overflow-tip";
import { Tip } from "@/components/ui/tooltip";
import { useAiRegistry, type Entry, type Provider } from "@/features/ai/use-registry";
import { FEATURE_ICONS } from "@/features/ai/assign-manager";
import {
  AddModelPopover,
  AddProviderButton,
  ProviderActions,
  RowActions,
} from "@/features/ai/model-manager/rows";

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


/**
 * 模型管理（cc-switch 式分组卡片）：服务商 = 分组（组头可编辑：名称 / 官网链接 / API Key / API 请求地址，
 * 组头可拖动排序，组头 + 号就地选模型添加），组内子类 = 模型条目（完整 id 即其身份，行内可删除）。
 * 模型条目没有编辑抽屉——选错就删了重加。指派哪个功能用哪条模型在「模型指派」页。
 */
export function ModelManager() {
  const { loading, providers, setProviders, entries, assignment, load } = useAiRegistry();
  const [query, setQuery] = useState("");
  /** 收起的服务商分组（默认全展开） */
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return entries;
    const providerNameById = new Map(providers.map((p) => [p.id, p.name]));
    return entries.filter((e) =>
      `${e.model} ${providerNameById.get(e.providerId) ?? ""}`.toLowerCase().includes(q),
    );
  }, [entries, providers, query]);

  /** 挂了该模型的具体功能：与模型指派逐项粒度一致 */
  const featuresOf = (id: number) =>
    AI_FEATURE_GROUPS.flatMap((group) => group.features).filter((feature) => assignment[feature] === id);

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
  const {
    ordered,
    listRef,
    width,
    height,
    isActive,
    setCardEl,
    onHandlePointerDown,
  } = useCardDrag({
    keys: groups.map((g) => g.key),
    onPersist: async (ordered) => {
      setProviders((prev) => {
        const map = new Map(prev.map((p) => [String(p.id), p]));
        const next = ordered.map((k) => map.get(k)).filter(Boolean) as Provider[];
        return next.concat(prev.filter((p) => !ordered.includes(String(p.id))));
      });
      await reorderRows("aiProvider", ordered.map(Number), { onFailRefresh: () => void load() });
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
      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="text-[12px] tabular-nums text-content-subtle">
          {new Set(filtered.map((e) => e.providerId)).size} 个服务商（{filtered.length} 个模型）
        </span>
        <div className="relative ml-auto">
          <Search
            size={14}
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-neutral-400"
          />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索模型 / 服务商"
            className="h-9 w-[260px] rounded-xl border border-neutral-200/80 bg-neutral-50/60 pl-8 pr-3 text-[12.5px] text-content-default outline-none transition-colors placeholder:text-neutral-400 hover:border-neutral-300 hover:bg-white focus:border-neutral-400 focus:bg-white"
          />
        </div>
        <AddProviderButton onDone={load} />
      </div>

      {providers.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-neutral-200 bg-white py-14 text-center">
          <SquarePlus size={18} className="text-neutral-300" />
          <span className="text-[13px] text-neutral-500">还没有配置服务商</span>
          <span className="text-[11.5px] text-neutral-500">
            点右上「添加服务商」：填名称、API 请求地址与 API Key，再往里添加模型
          </span>
        </div>
      ) : (
        <div className="flex flex-col gap-4" ref={listRef}>
          {ordered.map((key) => {
            const g = groups.find((x) => x.key === key);
            if (!g) return null;
            const p = g.provider;
            const isCollapsed = collapsed.has(g.key);
            const active = isActive(key);
            const groupKey = p.keyMasked;
            return (
              <Fragment key={key}>
                <div
                  ref={setCardEl(key)}
                  data-drag-card
                  data-key={key}
                  className={cn(
                    "relative overflow-hidden rounded-2xl border border-neutral-200/90 bg-white shadow-[0_1px_2px_rgba(16,24,40,0.025)] transition-[border-color,box-shadow] duration-300 hover:border-neutral-300 hover:shadow-[0_8px_24px_-20px_rgba(16,24,40,0.28)]",
                    active && "z-50 cursor-grabbing shadow-xl ring-1 ring-black/10",
                  )}
                  style={
                    active
                      ? { position: "fixed", width, left: 0, top: 0, willChange: "transform" }
                      : undefined
                  }
                >
                  {/* 组头：把手 + 彩色头像 + 名称 + 接口链接 + 元信息 + 添加/编辑/折叠 */}
                  <div className="group/head flex min-h-[64px] items-center gap-3 bg-white px-4 py-3">
                    <Tip label="拖动排序">
                      <span
                        onPointerDown={(ev) => onHandlePointerDown(ev, key)}
                        style={{ touchAction: "none" }}
                        aria-label="拖动排序"
                        className="flex w-5 shrink-0 cursor-grab items-center justify-center text-neutral-300 transition-colors hover:text-neutral-600 active:cursor-grabbing"
                      >
                        <GripVertical size={14} />
                      </span>
                    </Tip>
                    <span
                      className={cn(
                        "flex size-9 shrink-0 items-center justify-center rounded-[10px] text-[15px] font-semibold",
                        avatarTint(p.name),
                      )}
                    >
                      {p.name.slice(0, 1).toUpperCase()}
                    </span>
                    <div className="min-w-0 flex-1">
                      <OverflowTip label={p.name} side="top" maxWidth={320} className="py-1.5 text-sm leading-5">
                        {(ref) => (
                          <div ref={ref} className="truncate text-[14px] font-semibold leading-5 text-content-emphasis">
                            {p.name}
                          </div>
                        )}
                      </OverflowTip>
                      <OverflowTip
                        label={p.baseUrl || "未填写接口地址"}
                        side="top"
                        sideOffset={8}
                        maxWidth={440}
                        className="py-1.5 text-xs leading-4"
                      >
                        {(ref) => (
                          <div ref={ref} className="mt-px truncate text-[12px] leading-4 text-neutral-500">
                            {p.baseUrl}
                          </div>
                        )}
                      </OverflowTip>
                    </div>
                    <span className="hidden shrink-0 items-center gap-2.5 text-[12px] text-neutral-500 md:flex">
                      <span className="tabular-nums">{g.items.length} 个模型</span>
                      <span className="h-3 w-px bg-neutral-200" />
                      {groupKey ? (
                        <span className="flex items-center gap-1 tabular-nums">
                          <KeyRound size={12} className="text-neutral-400" />
                          {groupKey}
                        </span>
                      ) : (
                        <span className="text-neutral-400">未设密钥</span>
                      )}
                    </span>
                    <div className="flex shrink-0 items-center gap-0.5">
                      <AddModelPopover provider={p} existing={g.items.map((e) => e.model)} onDone={load} />
                      <ProviderActions provider={p} onDone={load} />
                    </div>
                    <Tip label={isCollapsed ? "展开" : "收起"}>
                      <button
                        onClick={() =>
                          setCollapsed((prev) => {
                            const next = new Set(prev);
                            if (next.has(g.key)) next.delete(g.key);
                            else next.add(g.key);
                            return next;
                          })
                        }
                        aria-label={isCollapsed ? "展开" : "收起"}
                        className="flex size-8 shrink-0 items-center justify-center rounded-lg text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-800"
                      >
                        <ChevronDown
                          size={14}
                          className={cn("transition-transform duration-200", isCollapsed && "-rotate-90")}
                        />
                      </button>
                    </Tip>
                  </div>

                  {/* 子类：该服务商下的模型（完整 id 即其身份），行内可删除 */}
                  {!isCollapsed ? (
                    <div className="border-t border-border-subtle/60">
                      {g.items.length === 0 ? (
                        <div className="px-[60px] py-3 text-[12px] text-neutral-500">
                          还没有模型，悬停组头点「+」从该服务商挑一个
                        </div>
                      ) : (
                        g.items.map((e) => {
                          const badges = featuresOf(e.id);
                          return (
                            <div
                              key={e.id}
                              className="group flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-neutral-100 py-3 pl-4 pr-4 transition-colors last:border-b-0 hover:bg-neutral-50/60 md:flex-nowrap md:pl-24"
                            >
                              <OverflowTip
                                label={e.model}
                                side="top"
                                sideOffset={8}
                                maxWidth={560}
                                className="py-1.5 font-mono text-[12.5px] leading-5"
                              >
                                {(ref) => (
                                  <span
                                    ref={ref}
                                    className="block min-w-0 flex-1 basis-full truncate font-mono text-[12.5px] font-medium leading-5 text-content-emphasis md:basis-auto"
                                  >
                                    {e.model}
                                  </span>
                                )}
                              </OverflowTip>
                                <span className="flex max-w-full shrink-0 flex-wrap items-center justify-end gap-1.5 whitespace-nowrap md:max-w-none md:flex-nowrap">
                                  {badges.length ? (
                                    badges.map((feature) => {
                                      const label = AI_FEATURE_LABELS[feature];
                                      const Icon = FEATURE_ICONS[feature];
                                      const color = AI_FEATURE_COLORS[feature] ?? "#737373";
                                      return (
                                        <Tip key={feature} label={label}>
                                          <span
                                            aria-label={label}
                                            className="flex h-6 items-center gap-1.5 rounded-full bg-neutral-100 pl-1.5 pr-2.5 text-[11px] font-medium text-neutral-600"
                                          >
                                            <Icon size={12} strokeWidth={1.9} style={{ color }} />
                                            <span>{label}</span>
                                          </span>
                                        </Tip>
                                      );
                                    })
                                  ) : (
                                    <span className="text-[11px] text-neutral-400">未指派</span>
                                  )}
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
                    style={{ height: height }}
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
