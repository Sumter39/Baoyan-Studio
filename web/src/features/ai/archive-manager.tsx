"use client";

import { useCallback, useEffect, useMemo, useState, type MouseEvent } from "react";
import { ArchiveRestore, ChevronRight, Loader2, MoreHorizontal, Search, Trash2, X } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dropdown } from "@/components/ui/dropdown";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { pad2 } from "@/features/ai/ai-format";
import { STATEMENT_SCENES, type DocRow } from "@/lib/statement";
import {
  batchDeleteDocs,
  batchDocAction,
  docAction,
  fetchArchiveSettings,
  fetchDocs,
  saveArchiveSettings,
} from "@/lib/statement-client";

const DAY_OPTIONS = [3, 7, 14, 30];
/** 每组初始渲染条数，显示更多每次 +50（ZCode archives 同款） */
const PAGE_SIZE = 50;

const SCENE_LABELS: Record<string, string> = Object.fromEntries(STATEMENT_SCENES.map((s) => [s.key, s.label]));
const OTHER_KEY = "__other";

/** 存档行时间：YYYY-MM-DD HH:mm（ZCode 归档行的绝对时间口径） */
const fmtTime = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

type Group = { key: string; label: string; items: DocRow[] };
type BatchResult = { ok: number; fail: number };
/** 删除确认目标：单条（标题进标题行）或组/筛选批量 */
type ConfirmTarget = { ids: number[]; title: string; subtitle?: string };

/** 自动存档开关（项目内无现成滑块开关，按 base-ui checkbox 的黑轨白钮样式自建） */
function Switch({ checked, disabled, onChange }: { checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative h-5 w-9 shrink-0 rounded-full transition-colors disabled:opacity-50",
        checked ? "bg-neutral-900" : "bg-neutral-200",
      )}
    >
      <span
        className={cn(
          "absolute top-0.5 size-4 rounded-full bg-white shadow transition-all duration-150",
          checked ? "left-[18px]" : "left-0.5",
        )}
      />
    </button>
  );
}

export function ArchiveManager() {
  const [docs, setDocs] = useState<DocRow[] | null>(null);
  const [loadErr, setLoadErr] = useState(false);
  const [settings, setSettings] = useState<{ enabled: boolean; days: number } | null>(null);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"updated" | "created">("updated");
  const [sceneFilter, setSceneFilter] = useState("all");
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set());
  const [limits, setLimits] = useState<Record<string, number>>({});
  const [menuFor, setMenuFor] = useState<{ key: string; label: string; x: number; y: number } | null>(null);
  const [confirm, setConfirm] = useState<ConfirmTarget | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<BatchResult | null>(null);

  const load = useCallback(async () => {
    setLoadErr(false);
    try {
      const [rows, cfg] = await Promise.all([fetchDocs(), fetchArchiveSettings().catch(() => null)]);
      setDocs(rows);
      if (cfg) setSettings(cfg);
    } catch {
      setLoadErr(true);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // 筛选变化后上一次的批量结果行不再成立
  useEffect(() => {
    setResult(null);
  }, [query, sceneFilter, sort]);

  const archived = useMemo(() => (docs ?? []).filter((d) => d.archivedAt), [docs]);
  const sceneKeyOf = useCallback((d: DocRow) => (SCENE_LABELS[d.scene] ? d.scene : OTHER_KEY), []);

  /** 搜索（只匹配标题）+ 场景筛选 + 排序（更新时间/创建时间降序），ZCode 归档树同一管道 */
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return archived
      .filter((d) => sceneFilter === "all" || sceneKeyOf(d) === sceneFilter)
      .filter((d) => !q || d.title.toLowerCase().includes(q))
      .sort((a, b) => {
        const av = new Date(sort === "created" ? a.createdAt : a.updatedAt).getTime();
        const bv = new Date(sort === "created" ? b.createdAt : b.updatedAt).getTime();
        return bv - av;
      });
  }, [archived, query, sceneFilter, sort, sceneKeyOf]);

  /** 按场景分组（声明序），未收录 scene 值落「其他」组垫底 */
  const groups = useMemo<Group[]>(() => {
    const byScene = new Map<string, DocRow[]>();
    for (const d of filtered) {
      const key = sceneKeyOf(d);
      const bucket = byScene.get(key);
      if (bucket) bucket.push(d);
      else byScene.set(key, [d]);
    }
    const out: Group[] = [];
    for (const s of STATEMENT_SCENES) {
      const items = byScene.get(s.key);
      if (items?.length) out.push({ key: s.key, label: s.label, items });
    }
    const other = byScene.get(OTHER_KEY);
    if (other?.length) out.push({ key: OTHER_KEY, label: "其他", items: other });
    return out;
  }, [filtered, sceneKeyOf]);

  /** 批量动作：逐条端点按条计数，失败 toast，成功出结果行 */
  const runBatch = async (ids: number[], kind: "unarchive" | "delete") => {
    const ok = kind === "delete" ? await batchDeleteDocs(ids) : await batchDocAction(ids, "unarchive");
    const fail = ids.length - ok;
    if (fail) toast.error(kind === "delete" ? "删除失败" : "恢复失败");
    if (ok) setResult({ ok, fail });
    await load();
  };

  const unarchiveOne = async (id: number) => {
    const j = (await docAction(id, "unarchive")) as { ok?: boolean } | null;
    if (!j?.ok) toast.error("恢复失败");
    await load();
  };

  const askDelete = (items: DocRow[]) => {
    if (!items.length) return;
    const one = items.length === 1;
    setConfirm({
      ids: items.map((d) => d.id),
      title: one ? `永久删除“${items[0].title}”？` : `永久删除这 ${items.length} 个存档会话？`,
      subtitle: one ? `${SCENE_LABELS[items[0].scene] ?? "其他"} · ${fmtTime(items[0].updatedAt)}` : undefined,
    });
  };

  const onDelete = async () => {
    if (!confirm) return;
    setBusy(true);
    try {
      await runBatch(confirm.ids, "delete");
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  };

  /** 设置卡：乐观更新，失败回滚（开关/时长即时生效，无保存钮） */
  const patchSettings = async (patch: { enabled?: boolean; days?: number }) => {
    if (!settings) return;
    const prev = settings;
    setSettings({ ...prev, ...patch });
    try {
      await saveArchiveSettings(patch);
    } catch {
      setSettings(prev);
      toast.error("保存设置失败");
    }
  };

  const openGroupMenu = (g: Group, e: MouseEvent<HTMLButtonElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    // 底部放不下向上翻（statement-sessions 同款）
    const y = r.bottom + 4 + 96 > window.innerHeight ? r.top - 100 : r.bottom + 4;
    setMenuFor({ key: g.key, label: g.label, x: r.right - 144, y });
  };

  const toggleGroup = (key: string) =>
    setOpenGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const limitOf = (key: string) => limits[key] ?? PAGE_SIZE;
  const filtersActive = query.trim() !== "" || sceneFilter !== "all";
  const hasOther = archived.some((d) => !SCENE_LABELS[d.scene]);

  return (
    <div className="flex w-full flex-col gap-6">
      {/* 自动存档设置（ZCode 归档管理分区同款：开关行 + 保留时长行） */}
      <section className="rounded-[14px] border border-border-subtle bg-white px-6 py-5">
        <div className="flex items-center justify-between gap-6">
          <div className="min-w-0">
            <div className="text-[13.5px] font-medium text-content-emphasis">自动存档旧会话</div>
            <p className="mt-1 text-[12px] leading-5 text-neutral-400">
              开启后，超过 {settings?.days ?? 14} 天没有改动的会话会自动移入已存档；置顶的会话不受影响。
            </p>
          </div>
          <Switch checked={settings?.enabled ?? false} disabled={!settings} onChange={(v) => patchSettings({ enabled: v })} />
        </div>
        <div className="mt-5 flex items-center justify-between gap-6 border-t border-border-subtle pt-5">
          <div className="min-w-0">
            <div className="text-[13.5px] font-medium text-content-emphasis">存档保留时长</div>
          </div>
          <div className="w-44 shrink-0">
            <Dropdown
              value={settings ? String(settings.days) : ""}
              placeholder="存档保留时长"
              disabled={!settings}
              options={DAY_OPTIONS.map((d) => ({ value: String(d), label: `${d} 天后存档` }))}
              onChange={(v) => patchSettings({ days: Number(v) })}
            />
          </div>
        </div>
      </section>

      {/* 已存档的会话（ZCode archives 管理页同款：全部删除 + 搜索/排序/场景筛选 + 分组折叠卡） */}
      <section>
        <div className="mb-3 flex items-center justify-between px-1">
          <h2 className="text-[15px] font-semibold text-content-emphasis">已存档的会话</h2>
          <button
            type="button"
            disabled={!filtered.length || busy}
            onClick={() => askDelete(filtered)}
            className="h-8 rounded-lg px-3 text-[12.5px] text-red-600 transition-colors hover:bg-red-50 disabled:pointer-events-none disabled:opacity-40"
          >
            {filtersActive ? "永久删除筛选结果" : "全部永久删除"}
          </button>
        </div>

        <div className="mb-4 flex flex-wrap items-center gap-3 px-1">
          <div className="relative w-72 max-w-full">
            <Search size={13} strokeWidth={1.7} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-neutral-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索已存档会话"
              className="h-9 w-full rounded-lg border border-border-subtle bg-white pl-8 pr-8 text-[13px] text-content-default outline-none transition-colors placeholder:text-neutral-400 focus:border-neutral-300"
            />
            {query && (
              <button
                type="button"
                aria-label="清除搜索"
                onClick={() => setQuery("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-neutral-400 transition-colors hover:text-neutral-600"
              >
                <X size={13} />
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[12px] text-neutral-400">排序方式</span>
            <div className="w-32">
              <Dropdown
                value={sort}
                placeholder="排序方式"
                options={[
                  { value: "updated", label: "更新时间" },
                  { value: "created", label: "创建时间" },
                ]}
                onChange={(v) => setSort(v as "updated" | "created")}
              />
            </div>
          </div>
          <div className="w-36">
            <Dropdown
              value={sceneFilter}
              placeholder="所有场景"
              options={[
                { value: "all", label: "所有场景" },
                ...STATEMENT_SCENES.map((s) => ({ value: s.key, label: s.label })),
                ...(hasOther ? [{ value: OTHER_KEY, label: "其他" }] : []),
              ]}
              onChange={setSceneFilter}
            />
          </div>
        </div>

        {result && (
          <div role="status" className="mb-3 flex items-center gap-2 px-1 text-[12px] text-neutral-500">
            成功 {result.ok} 项，失败 {result.fail} 项
            <button
              type="button"
              aria-label="关闭"
              onClick={() => setResult(null)}
              className="text-neutral-400 transition-colors hover:text-neutral-600"
            >
              <X size={12} />
            </button>
          </div>
        )}

        {loadErr ? (
          <div role="alert" className="flex items-center gap-3 px-1 py-8 text-[13px] text-neutral-500">
            无法读取存档会话
            <button
              type="button"
              onClick={load}
              className="h-8 rounded-lg border border-border-subtle px-3 text-[12.5px] text-neutral-600 transition-colors hover:bg-neutral-50"
            >
              重试
            </button>
          </div>
        ) : docs === null ? (
          <div className="flex items-center gap-2 px-1 py-8 text-[13px] text-neutral-400">
            <Loader2 size={14} className="animate-spin" />
            正在加载存档会话…
          </div>
        ) : !archived.length ? (
          <div className="py-12 text-center text-[13px] text-neutral-400">暂无已存档会话</div>
        ) : !groups.length ? (
          <div className="py-12 text-center text-[13px] text-neutral-400">没有匹配的存档会话</div>
        ) : (
          <div className="flex flex-col gap-4">
            {groups.map((g) => {
              const open = openGroups.has(g.key);
              const limit = limitOf(g.key);
              return (
                <div key={g.key} className="overflow-hidden rounded-xl border border-border-subtle bg-white">
                  <div className="flex items-center gap-2 py-2.5 pl-4 pr-3">
                    <button
                      type="button"
                      onClick={() => toggleGroup(g.key)}
                      aria-expanded={open}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    >
                      <ChevronRight
                        size={14}
                        strokeWidth={1.7}
                        className={cn("shrink-0 text-neutral-400 transition-transform duration-200", open && "rotate-90")}
                      />
                      <span className="truncate text-[13.5px] font-medium text-content-emphasis">{g.label}</span>
                      <span className="shrink-0 text-[12px] text-neutral-400">{g.items.length} 个会话</span>
                    </button>
                    <button
                      type="button"
                      aria-label={`${g.label}的存档操作`}
                      onClick={(e) => openGroupMenu(g, e)}
                      className="flex size-7 shrink-0 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-600"
                    >
                      <MoreHorizontal size={14} />
                    </button>
                  </div>
                  {open && (
                    <div className="divide-y divide-border-subtle border-t border-border-subtle">
                      {g.items.slice(0, limit).map((d) => (
                        <div key={d.id} className="flex min-w-0 items-center gap-3 px-4 py-3">
                          <span className="min-w-0 flex-1 truncate text-[13px] text-content-default">{d.title}</span>
                          <span className="shrink-0 text-[12px] tabular-nums text-neutral-400">
                            {fmtTime(sort === "created" ? d.createdAt : d.updatedAt)}
                          </span>
                          <button
                            type="button"
                            aria-label={`永久删除“${d.title}”`}
                            title={`永久删除“${d.title}”`}
                            onClick={() => askDelete([d])}
                            className="flex size-7 shrink-0 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-red-50 hover:text-red-600"
                          >
                            <Trash2 size={13.5} />
                          </button>
                          <button
                            type="button"
                            onClick={() => unarchiveOne(d.id)}
                            className="h-7 shrink-0 rounded-lg border border-border-subtle px-2.5 text-[12px] text-neutral-600 transition-colors hover:bg-neutral-50"
                          >
                            恢复
                          </button>
                        </div>
                      ))}
                      {g.items.length > limit && (
                        <button
                          type="button"
                          onClick={() => setLimits((prev) => ({ ...prev, [g.key]: limitOf(g.key) + PAGE_SIZE }))}
                          className="w-full py-2.5 text-center text-[12.5px] text-neutral-500 transition-colors hover:bg-neutral-50"
                        >
                          显示更多
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 组菜单（statement-sessions 同款手写弹出层）：全部恢复 / 全部永久删除 */}
      {menuFor && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={() => setMenuFor(null)}
            onContextMenu={(e) => {
              e.preventDefault();
              setMenuFor(null);
            }}
          />
          <div
            className="fixed z-50 w-36 rounded-lg border border-border-subtle bg-white py-1 shadow-lg"
            style={{ left: menuFor.x, top: menuFor.y }}
          >
            <button
              type="button"
              onClick={async () => {
                const g = groups.find((x) => x.key === menuFor.key);
                setMenuFor(null);
                if (g) await runBatch(g.items.map((d) => d.id), "unarchive");
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-[12.5px] text-neutral-700 transition-colors hover:bg-neutral-50"
            >
              <ArchiveRestore size={12} className="text-neutral-400" />
              全部恢复
            </button>
            <button
              type="button"
              onClick={() => {
                const g = groups.find((x) => x.key === menuFor.key);
                setMenuFor(null);
                if (g) askDelete(g.items);
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-[12.5px] text-red-600 transition-colors hover:bg-red-50"
            >
              <Trash2 size={12} />
              全部永久删除
            </button>
          </div>
        </>
      )}

      <ConfirmDialog
        open={confirm !== null}
        title={confirm?.title ?? ""}
        subtitle={confirm?.subtitle}
        description="会话记录将永久删除，无法恢复。"
        confirmText={confirm && confirm.ids.length > 1 ? `永久删除 ${confirm.ids.length} 个会话` : "永久删除"}
        busy={busy}
        onCancel={() => setConfirm(null)}
        onConfirm={onDelete}
      />
    </div>
  );
}
