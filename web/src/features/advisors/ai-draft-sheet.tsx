"use client";

import { Tip } from "@/components/ui/tooltip";
import { useEffect, useState } from "react";
import { ChevronDown, Loader2, X } from "lucide-react";
import { ADVISOR_STAGES, RECRUITING } from "@/lib/advisors";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

type Change = { from: string; to: string; evidence?: string };

type Draft = {
  id: number;
  advisorId: number;
  name: string;
  school: string;
  college: string;
  mailCount: number;
  current: { title: string; field: string; recruiting: string; stage: string };
  changes: Record<string, Change>;
  note: string;
};

const FIELD_LABELS: Record<string, string> = {
  title: "职称",
  field: "研究方向",
  recruiting: "招生情况",
  stage: "老师意向",
};

/** 勾选状态持久化键：按草稿 id 存，跨开关面板/刷新保留上次的选择 */
const PICKED_KEY = "advisors-ai-draft-picked";

function loadPicked(): number[] {
  try {
    const raw = localStorage.getItem(PICKED_KEY);
    return raw ? (JSON.parse(raw) as number[]) : [];
  } catch {
    return [];
  }
}

function savePicked(ids: Set<number>) {
  try {
    localStorage.setItem(PICKED_KEY, JSON.stringify([...ids]));
  } catch {
    /* 隐私模式等场景写不进去就静默跳过 */
  }
}

/**
 * AI 分析草稿确认面板：右侧滑出，支持逐条编辑 + 多选/全选批量保存或忽略。
 * AI 永远不直接写库——保存动作发生在用户点「保存所选」之后。
 */
export function AiDraftSheet({
  open,
  onClose,
  onChanged,
}: {
  open: boolean;
  onClose: () => void;
  /** 处理完成后通知父级刷新列表与角标 */
  onChanged: () => void;
}) {
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [loading, setLoading] = useState(false);
  /** 多选集合（空 = 没有勾选任何一条） */
  const [picked, setPicked] = useState<Set<number>>(() => new Set());
  /** 逐条编辑状态：字段新值 + 备注文本 */
  const [edits, setEdits] = useState<Record<number, { changes: Record<string, string>; note: string }>>({});
  const [busy, setBusy] = useState(false);
  const [openEvidence, setOpenEvidence] = useState<Set<string>>(() => new Set());

  const load = async () => {
    setLoading(true);
    const res = await fetch("/api/ai/resolve-drafts")
      .then((r) => r.json())
      .catch(() => ({ ok: false }));
    setLoading(false);
    if (!res.ok) return;
    setDrafts(res.drafts);
    setEdits(
      Object.fromEntries(
        (res.drafts as Draft[]).map((d) => [
          d.id,
          {
            changes: Object.fromEntries(Object.entries(d.changes).map(([k, c]) => [k, c.to])),
            note: d.note,
          },
        ]),
      ),
    );
    // 恢复上次的勾选（只保留现存草稿的 id）；没有记录时默认全不选
    const stored = new Set(loadPicked());
    const ids = (res.drafts as Draft[]).map((d) => d.id);
    setPicked(new Set(ids.filter((id) => stored.has(id))));
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 打开抽屉时立即显示加载态
    if (open) void load();
  }, [open]);

  const allPicked = drafts.length > 0 && picked.size === drafts.length;

  const toggle = (id: number) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      savePicked(next);
      return next;
    });

  const toggleAll = () => {
    const next = allPicked ? new Set<number>() : new Set(drafts.map((d) => d.id));
    savePicked(next);
    setPicked(next);
  };

  const setEdit = (id: number, patch: Partial<{ changes: Record<string, string>; note: string }>) =>
    setEdits((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }));

  const toggleEvidence = (key: string) =>
    setOpenEvidence((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const resolve = async (mode: "apply" | "dismiss") => {
    if (picked.size === 0 || busy) return;
    setBusy(true);
    const payload =
      mode === "apply"
        ? {
            apply: drafts
              .filter((d) => picked.has(d.id))
              .map((d) => ({ id: d.id, changes: edits[d.id]?.changes, note: edits[d.id]?.note })),
          }
        : { dismiss: [...picked] };
    const res = await fetch("/api/ai/resolve-drafts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    })
      .then((r) => r.json())
      .catch(() => ({ ok: false }));
    setBusy(false);
    if (!res.ok) {
      toast.error("处理失败，请重试");
      return;
    }
    if (mode === "apply") {
      toast.success(`已保存 ${res.applied} 条到导师库`);
      onChanged();
      onClose();
    } else {
      toast.success(`已忽略 ${res.dismissed} 条草稿`);
      setDrafts((prev) => prev.filter((d) => !picked.has(d.id)));
      const next = new Set<number>();
      savePicked(next);
      setPicked(next);
      onChanged();
    }
  };

  // 只要有草稿被勾选就允许保存（草稿允许没有字段改动、只有备注）
  const canSave = picked.size > 0 && !busy;

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[70]" role="dialog" aria-modal="true">
      <div className="overlay-in absolute inset-0 bg-black/25" onClick={onClose} />
      <div className="drawer-in absolute right-0 top-0 flex h-dvh w-full max-w-[480px] flex-col bg-neutral-50 shadow-[0_24px_64px_-24px_rgba(16,24,40,0.4)]">
        {/* 头部 */}
        <header className="flex items-center gap-2 border-b border-neutral-200 bg-white px-4 py-3">
          <span className="text-[14px] font-semibold text-content-emphasis">AI 分析草稿</span>
          <button
            onClick={onClose}
            className="ml-auto flex size-7 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-800"
          >
            <X size={15} />
          </button>
        </header>

        {/* 全选行 */}
        {drafts.length > 0 ? (
          <label className="flex cursor-pointer items-center gap-2 border-b border-neutral-200 bg-white px-4 py-2 text-[12px] text-neutral-600">
            <input type="checkbox" checked={allPicked} onChange={toggleAll} className="size-3.5 accent-neutral-900" />
            全选
            <span className="ml-auto tabular-nums text-neutral-400">
              已选 {picked.size}/{drafts.length}
            </span>
          </label>
        ) : null}

        {/* 草稿卡片列表 */}
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-16 text-[12.5px] text-neutral-400">
              <Loader2 size={14} className="animate-spin" /> 加载草稿…
            </div>
          ) : drafts.length === 0 ? (
            <div className="py-16 text-center text-[12.5px] text-neutral-400">没有待确认的草稿</div>
          ) : (
            <div className="flex flex-col gap-2">
              {drafts.map((d) => {
                const edit = edits[d.id];
                const checked = picked.has(d.id);
                const changeKeys = Object.keys(d.changes);
                return (
                  <div
                    key={d.id}
                    onClick={(e) => {
                      // 卡内交互控件（勾选框/输入框/下拉/按钮）不触发整卡勾选
                      if ((e.target as HTMLElement).closest("input,select,textarea,button,label")) return;
                      toggle(d.id);
                    }}
                    className={cn(
                      "cursor-pointer rounded-xl border bg-white p-3 transition-all duration-150",
                      checked
                        ? "border-neutral-900 ring-1 ring-neutral-900"
                        : "border-border-subtle hover:border-neutral-300",
                    )}
                  >
                    {/* 卡头：选择框 + 导师名 */}
                    <label className="flex cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggle(d.id)}
                        className="size-3.5 accent-neutral-900"
                      />
                      <span className="truncate text-[13px] font-medium text-content-emphasis">{d.name}</span>
                      <span className="shrink-0 truncate text-[11px] text-neutral-400">
                        {d.school || "未填学校"}
                        {d.college ? ` · ${d.college}` : ""} · {d.mailCount} 封来信
                      </span>
                    </label>

                    {/* 字段改动：旧值(划线) → 新值(可编辑) */}
                    {changeKeys.length > 0 ? (
                      <div className="mt-2 flex flex-col gap-1.5 border-t border-neutral-100 pt-2">
                        {changeKeys.map((key) => {
                          const c = d.changes[key];
                          const value = edit?.changes[key] ?? c.to;
                          const isEnum = key === "recruiting" || key === "stage";
                          const evKey = `${d.id}:${key}`;
                          const evOpen = openEvidence.has(evKey);
                          return (
                            <div key={key} className="flex items-center gap-2 text-[12px]">
                              <span className="w-[56px] shrink-0 text-neutral-400">{FIELD_LABELS[key]}</span>
                              {c.from ? (
                                <span className="shrink-0 text-neutral-400 line-through">{c.from}</span>
                              ) : (
                                <span className="shrink-0 text-[10.5px] text-emerald-600">新增</span>
                              )}
                              <span className="shrink-0 text-neutral-300">→</span>
                              {isEnum ? (
                                <select
                                  value={value}
                                  onChange={(e) =>
                                    setEdit(d.id, {
                                      changes: { ...edit?.changes, [key]: e.target.value },
                                    })
                                  }
                                  className="h-6 min-w-0 flex-1 rounded border border-border-subtle bg-white px-1 text-[12px] outline-none focus:border-neutral-400"
                                >
                                  {(key === "recruiting"
                                    ? RECRUITING.map((r) => r.key)
                                    : ADVISOR_STAGES.map((s) => s.key)
                                  ).map((o) => (
                                    <option key={o} value={o}>
                                      {o}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <input
                                  value={value}
                                  onChange={(e) =>
                                    setEdit(d.id, {
                                      changes: { ...edit?.changes, [key]: e.target.value },
                                    })
                                  }
                                  className="h-6 min-w-0 flex-1 rounded border border-border-subtle px-1.5 text-[12px] outline-none focus:border-neutral-400"
                                />
                              )}
                              {c.evidence ? (
                                <Tip label="来信依据">
                                  <button
                                    onClick={() => toggleEvidence(evKey)}
                                    className="flex size-5 shrink-0 items-center justify-center rounded text-neutral-300 transition-colors hover:bg-neutral-100 hover:text-neutral-600"
                                  >
                                    <ChevronDown
                                      size={12}
                                      className={cn("transition-transform duration-200", evOpen && "rotate-180")}
                                    />
                                  </button>
                                </Tip>
                              ) : null}
                            </div>
                          );
                        })}
                        {/* 证据引用 */}
                        {changeKeys
                          .filter((key) => d.changes[key].evidence && openEvidence.has(`${d.id}:${key}`))
                          .map((key) => (
                            <p
                              key={key}
                              className="rounded-md bg-neutral-50 px-2 py-1.5 text-[11px] leading-4 text-neutral-500"
                            >
                              「{d.changes[key].evidence}」
                            </p>
                          ))}
                      </div>
                    ) : (
                      <p className="mt-2 border-t border-neutral-100 pt-2 text-[11.5px] text-neutral-400">
                        未提取到需要更新的字段
                      </p>
                    )}

                    {/* AI 备注（AI 生成、可编辑；保存后覆盖导师备注） */}
                    <div className="mt-2 border-t border-neutral-100 pt-2">
                      <div className="mb-1 flex items-center gap-1.5">
                        <span className="text-[11px] font-semibold text-neutral-600">AI 备注</span>
                        <span className="text-[10.5px] text-neutral-400">保存后覆盖导师备注</span>
                      </div>
                      <textarea
                        value={edit?.note ?? ""}
                        onChange={(e) => setEdit(d.id, { note: e.target.value })}
                        placeholder="（本条草稿没有提取到值得记录的备注）"
                        rows={Math.min(6, Math.max(2, (edit?.note ?? "").split("\n").length))}
                        className="w-full resize-none rounded-lg border border-border-subtle bg-neutral-50/60 px-2 py-1.5 text-[12px] leading-5 text-content-default outline-none transition-colors placeholder:text-neutral-300 focus:border-neutral-400 focus:bg-white"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 底部操作条：多选批量处理 */}
        {drafts.length > 0 ? (
          <footer className="flex items-center gap-2 border-t border-neutral-200 bg-white px-4 py-3">
            <button
              onClick={() => void resolve("dismiss")}
              disabled={!canSave}
              className="h-9 rounded-lg border border-border-subtle px-3 text-[12.5px] text-neutral-600 transition-colors hover:border-neutral-300 disabled:opacity-45"
            >
              忽略所选
            </button>
            <button
              onClick={() => void resolve("apply")}
              disabled={!canSave}
              className="ml-auto flex h-9 items-center gap-1.5 rounded-lg bg-neutral-900 px-4 text-[12.5px] font-medium text-white transition-colors hover:bg-neutral-800 disabled:opacity-45"
            >
              {busy ? <Loader2 size={13} className="animate-spin" /> : null}
              保存所选{picked.size > 0 ? ` ${picked.size} 条` : ""}
            </button>
          </footer>
        ) : null}
      </div>
    </div>
  );
}
