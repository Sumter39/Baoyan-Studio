"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Archive, ArchiveRestore, ArrowDown, ChevronRight, CircleAlert, Loader2, MoreHorizontal, Search, Trash2, X } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dropdown } from "@/components/ui/dropdown";
import { Input } from "@/components/ui/input";
import { OverflowTip } from "@/components/ui/overflow-tip";
import { Popover } from "@/components/ui/popover";
import { Segmented } from "@/components/ui/segmented";
import { Tip } from "@/components/ui/tooltip";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { pad2 } from "@/features/ai/format";
import { WRITER_SCENES, type DocRow } from "@/lib/writer";
import { useCourseHome } from "@/features/courses/home/course-home-provider";
import {
  docAction,
  fetchArchiveSettings,
  fetchDocs,
  saveArchiveSettings,
} from "@/lib/writer/client";

const DAY_OPTIONS = [3, 7, 14, 30];
const PAGE_SIZE = 50;
const ARCHIVE_SORT_LABELS = { archived: "存档时间", created: "创建时间" } as const;
type ArchiveSortField = keyof typeof ARCHIVE_SORT_LABELS;
type ArchiveSortDirection = "asc" | "desc";
const SCENE_LABELS: Record<string, string> = Object.fromEntries(WRITER_SCENES.map((s) => [s.key, s.label]));
const OTHER_KEY = "__other";
const TYPE_LABELS: Record<string, string> = {
  single: "单选题",
  multiple: "多选题",
  judge: "判断题",
  fill: "填空题",
};

const fmtTime = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

type ArchiveKind = "doc" | "course" | "question";
type Unit = "会话" | "课程" | "题";
type LearnArchiveData = {
  courses: {
    id: number;
    name: string;
    archivedAt: string;
    createdAt: string;
    chapterCount: number;
    coursewareCount: number;
  }[];
  questions: {
    id: number;
    courseId: number;
    courseName: string;
    chapterTitle: string;
    stem: string;
    type: string;
    archivedAt: string;
    createdAt: string;
  }[];
};
type ArchiveEntry = {
  key: string;
  kind: ArchiveKind;
  id: number;
  title: string;
  context?: string;
  groupKey: string;
  groupLabel: string;
  unit: Unit;
  archivedAt: string;
  createdAt: string;
  courseId?: number;
};
type Group = { key: string; label: string; unit: Unit; items: ArchiveEntry[]; children?: Group[] };
type BatchResult = { ok: number; fail: number };
type ConfirmTarget = { items: ArchiveEntry[]; title: string; subtitle?: string };

async function fetchLearnArchives(): Promise<LearnArchiveData> {
  const res = await fetch("/api/learn/archive", { cache: "no-store" });
  const json = await res.json();
  if (!res.ok || !json.ok || !Array.isArray(json.courses) || !Array.isArray(json.questions)) {
    throw new Error(String(json.error ?? "读取课程存档失败"));
  }
  return json as LearnArchiveData;
}

async function readArchiveData() {
  const [rows, learnRows, cfg] = await Promise.all([
    fetchDocs(),
    fetchLearnArchives(),
    fetchArchiveSettings().catch(() => null),
  ]);
  return { rows, learnRows, cfg };
}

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

function ArchiveSortControl({
  sortBy,
  direction,
  onSortByChange,
  onDirectionChange,
}: {
  sortBy: ArchiveSortField;
  direction: ArchiveSortDirection;
  onSortByChange: (value: ArchiveSortField) => void;
  onDirectionChange: () => void;
}) {
  return (
    <div className="flex h-10 shrink-0 rounded-[9px] border border-neutral-200 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
      <Popover
        portal
        summaryAriaLabel={`排序字段：${ARCHIVE_SORT_LABELS[sortBy]}`}
        summaryClass="flex h-full w-[104px] items-center rounded-l-[8px] px-3 text-[12.5px] font-medium text-neutral-700 transition-colors hover:bg-neutral-50"
        panelClass="w-[104px] min-w-0 rounded-md p-1"
        align="left"
        summary={<span>{ARCHIVE_SORT_LABELS[sortBy]}</span>}
      >
        {(close) => (
          <div role="menu" aria-label="排序字段">
            {(Object.entries(ARCHIVE_SORT_LABELS) as [ArchiveSortField, string][]).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="menuitemradio"
                aria-checked={sortBy === value}
                onClick={() => {
                  onSortByChange(value);
                  close();
                }}
                className={cn(
                  "flex h-9 w-full items-center rounded px-2.5 py-1.5 text-left text-[12.5px] leading-4 transition-colors duration-150 hover:bg-neutral-100",
                  sortBy === value && "bg-blue-50 font-medium text-blue-700",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </Popover>
      <button
        type="button"
        aria-label={`当前${direction === "desc" ? "降序" : "升序"}，点击切换为${direction === "desc" ? "升序" : "降序"}`}
        onClick={onDirectionChange}
        className="flex w-10 shrink-0 items-center justify-center rounded-r-[8px] border-l border-neutral-200 text-neutral-600 transition-colors hover:bg-neutral-50"
      >
        <ArrowDown className={cn("size-[17px] transition-transform duration-300 ease-out", direction === "asc" && "rotate-180")} />
      </button>
    </div>
  );
}

export function ArchiveManager() {
  const router = useRouter();
  const { applyOp, revertOp } = useCourseHome();
  const [docs, setDocs] = useState<DocRow[] | null>(null);
  const [learn, setLearn] = useState<LearnArchiveData | null>(null);
  const [loadErr, setLoadErr] = useState(false);
  const [settings, setSettings] = useState<{ enabled: boolean; days: number } | null>(null);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<ArchiveSortField>("archived");
  const [direction, setDirection] = useState<ArchiveSortDirection>("desc");
  const [kindFilter, setKindFilter] = useState<"all" | ArchiveKind>("all");
  const [openGroups, setOpenGroups] = useState<Set<string>>(() => new Set(["docs", "courses", "questions"]));
  const [limits, setLimits] = useState<Record<string, number>>({});
  const [confirm, setConfirm] = useState<ConfirmTarget | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<BatchResult | null>(null);

  const load = useCallback(async () => {
    try {
      const { rows, learnRows, cfg } = await readArchiveData();
      setLoadErr(false);
      setDocs(rows);
      setLearn(learnRows);
      if (cfg) setSettings(cfg);
    } catch {
      setLoadErr(true);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void readArchiveData()
      .then(({ rows, learnRows, cfg }) => {
        if (!active) return;
        setLoadErr(false);
        setDocs(rows);
        setLearn(learnRows);
        if (cfg) setSettings(cfg);
      })
      .catch(() => {
        if (active) setLoadErr(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const entries = useMemo<ArchiveEntry[]>(() => {
    const docEntries: ArchiveEntry[] = (docs ?? [])
      .filter((doc) => doc.archivedAt)
      .map((doc) => {
        const key = SCENE_LABELS[doc.scene] ? doc.scene : OTHER_KEY;
        return {
          key: `doc:${doc.id}`,
          kind: "doc",
          id: doc.id,
          title: doc.title,
          groupKey: key,
          groupLabel: SCENE_LABELS[key] ?? "其他",
          unit: "会话",
          archivedAt: doc.archivedAt!,
          createdAt: doc.createdAt,
        };
      });
    const courseEntries: ArchiveEntry[] = (learn?.courses ?? []).map((course) => ({
      key: `course:${course.id}`,
      kind: "course",
      id: course.id,
      title: course.name,
      context: `${course.chapterCount} 章，${course.coursewareCount} 个课件`,
      groupKey: "courses",
      groupLabel: "课程",
      unit: "课程",
      archivedAt: course.archivedAt,
      createdAt: course.createdAt,
    }));
    const questionEntries: ArchiveEntry[] = (learn?.questions ?? []).map((question) => ({
      key: `question:${question.id}`,
      kind: "question",
      id: question.id,
      title: question.stem,
      context: `${question.chapterTitle || "未分章"}，${TYPE_LABELS[question.type] ?? "题目"}`,
      groupKey: `questions:${question.courseId}`,
      groupLabel: question.courseName,
      unit: "题",
      archivedAt: question.archivedAt,
      createdAt: question.createdAt,
      courseId: question.courseId,
    }));
    return [...docEntries, ...courseEntries, ...questionEntries];
  }, [docs, learn]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries
      .filter((entry) => kindFilter === "all" || entry.kind === kindFilter)
      .filter((entry) => !q || entry.title.toLowerCase().includes(q) || entry.context?.toLowerCase().includes(q))
      .sort((a, b) => {
        const av = new Date(sort === "created" ? a.createdAt : a.archivedAt).getTime();
        const bv = new Date(sort === "created" ? b.createdAt : b.archivedAt).getTime();
        return direction === "asc" ? av - bv : bv - av;
      });
  }, [entries, query, kindFilter, sort, direction]);

  const groups = useMemo<Group[]>(() => {
    const docs = filtered.filter((entry) => entry.kind === "doc");
    const courses = filtered.filter((entry) => entry.kind === "course");
    const questions = filtered.filter((entry) => entry.kind === "question");
    const docGroups: Group[] = [];
    for (const scene of WRITER_SCENES) {
      const items = docs.filter((entry) => entry.groupKey === scene.key);
      if (items.length) docGroups.push({ key: scene.key, label: scene.label, unit: "会话", items });
    }
    const otherDocs = docs.filter((entry) => entry.groupKey === OTHER_KEY);
    if (otherDocs.length) docGroups.push({ key: OTHER_KEY, label: "其他", unit: "会话", items: otherDocs });
    const questionGroups = new Map<string, ArchiveEntry[]>();
    for (const entry of questions) {
      const bucket = questionGroups.get(entry.groupKey);
      if (bucket) bucket.push(entry);
      else questionGroups.set(entry.groupKey, [entry]);
    }
    const questionChildren: Group[] = [...questionGroups.entries()]
      .map(([key, items]) => ({ key, label: items[0].groupLabel, unit: "题" as const, items }))
      .sort((a, b) => a.label.localeCompare(b.label, "zh-CN"));
    return [
      ...(docs.length ? [{ key: "docs", label: "AI 文书", unit: "会话" as const, items: docs, children: docGroups }] : []),
      ...(courses.length ? [{ key: "courses", label: "课程", unit: "课程" as const, items: courses }] : []),
      ...(questions.length ? [{ key: "questions", label: "练习题", unit: "题" as const, items: questions, children: questionChildren }] : []),
    ];
  }, [filtered]);

  const restoreEntry = async (entry: ArchiveEntry): Promise<boolean> => {
    if (entry.kind === "doc") return !!(await docAction(entry.id, "unarchive"))?.ok;
    if (entry.kind === "course") {
      const op = { type: "archive" as const, id: entry.id, archived: false };
      applyOp(op);
      try {
        const res = await fetch(`/api/learn/courses/${entry.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ archived: false }),
        });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.ok) {
          revertOp(op);
          return false;
        }
        return true;
      } catch (error) {
        revertOp(op);
        throw error;
      }
    }
    if (!entry.courseId) return false;
    const res = await fetch(`/api/learn/quiz/questions/${entry.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ courseId: entry.courseId, restore: true }),
    });
    const json = await res.json().catch(() => null);
    return !!res.ok && !!json?.ok;
  };

  const deleteEntry = async (entry: ArchiveEntry): Promise<boolean> => {
    if (entry.kind === "question") {
      const res = await fetch(`/api/learn/quiz/questions/${entry.id}?courseId=${entry.courseId}&hard=1`, { method: "DELETE" });
      return res.ok;
    }
    const res = await fetch(entry.kind === "course" ? `/api/learn/courses/${entry.id}` : `/api/statement/docs?id=${entry.id}`, {
      method: "DELETE",
    });
    if (res.ok && entry.kind === "course") applyOp({ type: "delete", id: entry.id });
    return res.ok;
  };

  const finishEntries = async (items: ArchiveEntry[]) => {
    await load();
    if (items.some((entry) => entry.kind === "course")) router.refresh();
  };

  const runEntries = async (items: ArchiveEntry[], action: "restore" | "delete") => {
    const results: boolean[] = [];
    for (const entry of items) {
      try {
        results.push(await (action === "restore" ? restoreEntry(entry) : deleteEntry(entry)));
      } catch {
        results.push(false);
      }
    }
    const ok = results.filter(Boolean).length;
    const fail = items.length - ok;
    if (fail) toast.error(action === "restore" ? "恢复失败" : "删除失败");
    if (ok) setResult({ ok, fail });
    await finishEntries(items);
  };

  const restoreOne = async (entry: ArchiveEntry) => {
    try {
      const ok = await restoreEntry(entry);
      if (!ok) toast.error("恢复失败");
      await finishEntries([entry]);
    } catch {
      toast.error("恢复失败");
      await finishEntries([entry]);
    }
  };

  const askDelete = (items: ArchiveEntry[]) => {
    if (!items.length) return;
    const one = items.length === 1;
    setConfirm({
      items,
      title: one ? `永久删除“${items[0].title}”？` : `永久删除这 ${items.length} 项存档？`,
      subtitle: one ? items[0].context ?? items[0].groupLabel : undefined,
    });
  };

  const onDelete = async () => {
    if (!confirm) return;
    setBusy(true);
    try {
      await runEntries(confirm.items, "delete");
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  };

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

  const toggleGroup = (key: string, open: boolean) =>
    setOpenGroups((prev) => {
      const next = new Set(prev);
      if (open) next.add(key);
      else next.delete(key);
      return next;
    });

  const limitOf = (key: string) => limits[key] ?? PAGE_SIZE;
  const loading = docs === null || learn === null;

  const renderRows = (group: Group, depth: number) => {
    const limit = limitOf(group.key);
    return (
      <div className="divide-y divide-neutral-100 border-t border-neutral-100">
        {group.items.slice(0, limit).map((entry) => (
          <div
            key={entry.key}
            className={cn(
              "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 py-3 transition-colors duration-300 hover:bg-neutral-50/70 sm:grid-cols-[minmax(0,1fr)_112px_32px_64px]",
              depth === 0 ? "pr-4 pl-[38px] sm:pr-5 sm:pl-[42px]" : "pr-4 pl-[59px] sm:pr-5 sm:pl-[63px]",
            )}
          >
            <div className="col-span-2 min-w-0 sm:col-span-1">
              <OverflowTip
                label={entry.title}
                side="top"
                maxWidth={520}
                className="text-[13.5px] leading-5"
              >
                {(ref) => (
                  <div ref={ref} className="truncate text-[13.5px] leading-5 text-content-default">
                    {entry.title}
                  </div>
                )}
              </OverflowTip>
            </div>
            <span className="col-start-1 row-start-2 shrink-0 text-[12px] leading-4 tabular-nums text-content-subtle sm:col-start-auto sm:row-start-auto">
              {fmtTime(sort === "created" ? entry.createdAt : entry.archivedAt)}
            </span>
            <div className="col-start-2 row-start-2 flex items-center justify-end gap-2 sm:contents">
              <Tip label={`永久删除“${entry.title}”`}>
                <button
                  type="button"
                  aria-label={`永久删除“${entry.title}”`}
                  onClick={() => askDelete([entry])}
                  className="flex size-8 shrink-0 items-center justify-center rounded-md text-content-subtle transition-colors duration-300 hover:bg-red-50 hover:text-red-600"
                >
                  <Trash2 size={14} />
                </button>
              </Tip>
              <button
                type="button"
                onClick={() => void restoreOne(entry)}
                className="flex h-8 w-16 shrink-0 items-center justify-center rounded-lg border border-border-subtle px-3 text-[12.5px] text-content-default transition-colors duration-300 hover:bg-neutral-50"
              >
                恢复
              </button>
            </div>
          </div>
        ))}
        {group.items.length > limit && (
          <button
            type="button"
            onClick={() => setLimits((prev) => ({ ...prev, [group.key]: limitOf(group.key) + PAGE_SIZE }))}
            className="w-full py-2.5 text-center text-[12.5px] text-content-subtle transition-colors duration-300 hover:bg-neutral-50"
          >
            显示更多
          </button>
        )}
      </div>
    );
  };

  function renderGroup(group: Group, depth: number) {
    const top = depth === 0;
    const open = openGroups.has(group.key);
    return (
      <Collapsible key={group.key} open={open} onOpenChange={(next) => toggleGroup(group.key, next)}>
        <section
          className={cn(
            top
              ? "overflow-hidden rounded-2xl border border-neutral-200/90 bg-white shadow-[0_1px_2px_rgba(16,24,40,0.025)]"
              : "border-t border-neutral-100",
          )}
        >
          <div
            className={cn(
              "flex items-center gap-2",
              top ? "h-11 px-4 sm:px-5" : "h-9 pr-4 pl-[38px] sm:pr-5 sm:pl-[42px]",
            )}
          >
            <CollapsibleTrigger className="group flex min-w-0 flex-1 items-center gap-2 text-left">
              <ChevronRight
                size={top ? 14 : 13}
                strokeWidth={1.7}
                className={cn("shrink-0 text-content-subtle transition-transform duration-300", open && "rotate-90")}
              />
              <span
                className={cn(
                  "truncate leading-5",
                  top ? "text-[14px] font-semibold text-content-emphasis" : "text-[14px] font-semibold text-content-default",
                )}
              >
                {group.label}
              </span>
            </CollapsibleTrigger>
            <span className="w-8 shrink-0 text-right text-[12px] leading-4 tabular-nums text-content-subtle" aria-label={`${group.items.length} ${group.unit}`}>
              {group.items.length}
            </span>
            <Popover
              summary={<MoreHorizontal size={14} />}
              summaryAriaLabel={`${group.label}的存档操作`}
              summaryClass="flex size-8 shrink-0 items-center justify-center rounded-md text-content-subtle transition-colors duration-300 hover:bg-neutral-100 hover:text-content-emphasis"
              panelClass="w-44 p-1.5"
              portal
            >
              {(close) => (
                <div role="menu" aria-label={`${group.label}的存档操作`}>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={async () => {
                      close();
                      await runEntries(group.items, "restore");
                    }}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[13px] text-content-default transition-colors duration-300 hover:bg-neutral-50"
                  >
                    <ArchiveRestore size={14} className="text-content-subtle" />
                    全部恢复
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      close();
                      askDelete(group.items);
                    }}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[13px] text-red-600 transition-colors duration-300 hover:bg-red-50"
                  >
                    <Trash2 size={14} />
                    全部永久删除
                  </button>
                </div>
              )}
            </Popover>
          </div>
          <CollapsibleContent>
            {group.children?.length ? group.children.map((child) => renderGroup(child, depth + 1)) : renderRows(group, depth)}
          </CollapsibleContent>
        </section>
      </Collapsible>
    );
  }

  return (
    <div className="flex w-full flex-col gap-4">
      <section className="overflow-hidden rounded-2xl border border-neutral-200/90 bg-white shadow-[0_1px_2px_rgba(16,24,40,0.025)]">
        <div className="flex min-h-[52px] items-center justify-between gap-6 px-5 py-2.5">
          <div className="min-w-0">
            <div className="text-[13.5px] font-medium leading-5 text-content-emphasis">自动存档旧会话</div>
            <p className="mt-0.5 text-[12px] leading-4 text-content-subtle">
              开启后，超过 {settings?.days ?? 14} 天没有改动的会话会自动移入已存档；置顶的会话不受影响。
            </p>
          </div>
          <Switch checked={settings?.enabled ?? false} disabled={!settings} onChange={(v) => patchSettings({ enabled: v })} />
        </div>
        <div className="flex min-h-[52px] items-center justify-between gap-6 border-t border-neutral-100 px-5 py-2.5">
          <div className="text-[13.5px] font-medium leading-5 text-content-emphasis">存档保留时长</div>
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

      <section>
        <div className="mb-3 flex items-center justify-between px-1">
          <h2 className="text-[14px] font-semibold leading-5 text-content-emphasis">已存档</h2>
          <button
            type="button"
            disabled={!filtered.length || busy}
            onClick={() => askDelete(filtered)}
            className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 text-[12.5px] font-medium whitespace-nowrap text-red-600 transition-colors duration-300 hover:bg-red-50 disabled:pointer-events-none disabled:opacity-40"
          >
            <Trash2 size={13} />
            永久删除
          </button>
        </div>

        <div className="mb-4 flex flex-col gap-3 rounded-2xl border border-neutral-200/90 bg-white p-3 shadow-[0_1px_2px_rgba(16,24,40,0.025)] xl:flex-row xl:items-center xl:justify-between">
          <div className="relative w-full xl:w-[260px]">
            <Search size={14} strokeWidth={1.8} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-content-subtle" />
            <Input
              value={query}
              onChange={(e) => { setQuery(e.target.value); setResult(null); }}
              placeholder="搜索存档"
              aria-label="搜索存档"
              className="h-9 rounded-lg border-neutral-200/80 bg-neutral-50/60 pl-9 pr-9 text-[13px] text-content-default placeholder:text-content-subtle hover:border-neutral-300 focus:border-neutral-300 focus:bg-white"
            />
            {query && (
              <button
                type="button"
                aria-label="清除搜索"
                onClick={() => { setQuery(""); setResult(null); }}
                className="absolute right-2 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-content-subtle transition-colors duration-300 hover:bg-neutral-100 hover:text-content-emphasis"
              >
                <X size={13} />
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Segmented
              value={kindFilter}
              size="md"
              label="存档类型"
              items={[
                { key: "all", label: "全部" },
                { key: "doc", label: "AI 文书" },
                { key: "course", label: "课程" },
                { key: "question", label: "练习题" },
              ]}
              onChange={(value) => {
                setKindFilter(value);
                setResult(null);
              }}
            />
            <ArchiveSortControl
              sortBy={sort}
              direction={direction}
              onSortByChange={(value) => {
                setSort(value);
                setResult(null);
              }}
              onDirectionChange={() => setDirection((value) => value === "desc" ? "asc" : "desc")}
            />
          </div>
        </div>

        {result && (
          <div role="status" className="mb-3 flex items-center gap-2 px-1 text-[12px] text-content-subtle">
            成功 {result.ok} 项，失败 {result.fail} 项
            <button
              type="button"
              aria-label="关闭"
              onClick={() => setResult(null)}
              className="text-content-subtle transition-colors duration-300 hover:text-content-emphasis"
            >
              <X size={12} />
            </button>
          </div>
        )}

        {loadErr ? (
          <div role="alert" className="flex items-center justify-center gap-3 rounded-2xl border border-dashed border-neutral-200 bg-white px-6 py-14 text-[13px] text-content-subtle">
            <CircleAlert size={18} strokeWidth={1.6} className="text-neutral-300" />
            无法读取存档
            <button
              type="button"
              onClick={load}
              className="h-8 rounded-lg border border-border-subtle px-3 text-[12.5px] text-content-default transition-colors duration-300 hover:bg-neutral-50"
            >
              重试
            </button>
          </div>
        ) : loading ? (
          <div className="flex items-center justify-center gap-2 rounded-2xl border border-dashed border-neutral-200 bg-white px-6 py-14 text-[13px] text-content-subtle">
            <Loader2 size={14} className="animate-spin" />
            正在加载存档…
          </div>
        ) : !entries.length ? (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-neutral-200 bg-white px-6 py-14 text-center">
            <Archive size={20} strokeWidth={1.5} className="text-neutral-300" />
            <span className="text-[13px] text-content-subtle">暂无存档</span>
          </div>
        ) : !groups.length ? (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-neutral-200 bg-white px-6 py-14 text-center">
            <Search size={20} strokeWidth={1.5} className="text-neutral-300" />
            <span className="text-[13px] text-content-subtle">没有匹配的存档</span>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {groups.map((group) => renderGroup(group, 0))}
          </div>
        )}
      </section>

      <ConfirmDialog
        open={confirm !== null}
        title={confirm?.title ?? ""}
        subtitle={confirm?.subtitle}
        description={confirm?.items.some((entry) => entry.kind === "course")
          ? "课程章节、课件、对话、题目及磁盘文件将一并删除，无法恢复。"
          : confirm?.items.some((entry) => entry.kind === "question")
            ? "题目、作答记录、错题和收藏将一并删除，练习统计会同步更新，无法恢复。"
            : confirm && confirm.items.length > 1
              ? "所选存档及其关联记录将一并删除，无法恢复。"
              : "会话记录将永久删除，无法恢复。"}
        confirmText={confirm && confirm.items.length > 1 ? `永久删除 ${confirm.items.length} 项` : "永久删除"}
        busy={busy}
        onCancel={() => setConfirm(null)}
        onConfirm={onDelete}
      />
    </div>
  );
}
