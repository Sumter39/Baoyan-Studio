"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Select } from "@base-ui/react/select";
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  ChevronsUpDown,
  ListOrdered,
  Loader2,
  Minus,
  RotateCcw,
  Settings2,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { putSetting } from "@/lib/synced-storage";
import { readSessionMemory, useScrollMemory, writeSessionMemory } from "@/hooks/use-scroll-memory";
import { ShimmerButton } from "@/components/ui/shimmer-button";
import { FileTypeIcon } from "@/components/file-type-icon";
import { Popover } from "@/components/ui/popover";
import { Tip, Tooltip, TooltipTrigger } from "@/components/ui/tooltip";
import { LightTipContent } from "@/components/ui/overflow-tip";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { COURSEWARE_ACCEPT } from "@/features/courses/workbench/tabs";
import {
  DEFAULT_COURSEWARE_SORT as DEFAULT_SORT,
  readCoursewareCustom,
  readCoursewareSort,
  sortCourseware,
  subscribeCoursewareSort,
  writeCoursewareCustom,
  writeCoursewareSort,
  compileCoursewareCompare,
  type CoursewareSortDir as SortDir,
  type CoursewareSortKey as SortKey,
} from "@/features/courses/courseware-sort";
import { formatFullTime, formatManageTime } from "./manage-time";

/** 管理页一行的最小数据形状：真实页给 WorkbenchFile，演示页给本地 mock 行 */
export type ManageRow = {
  id: number;
  name: string;
  ext: string;
  /** ISO 时间 */
  uploadedAt: string;
  /** 最近一次成功生成的时间（ISO）；null = 从未生成或历史数据无记录 */
  generatedAt: string | null;
  /** 当前正文里有这份课件生成的内容 */
  hasMapping: boolean;
};

type ColKey = "status" | "uploadedAt" | "generatedAt";

const DEFAULT_COLS: Record<ColKey, boolean> = { status: true, uploadedAt: true, generatedAt: true };
const COL_LABELS: Record<ColKey, string> = { status: "状态", uploadedAt: "上传时间", generatedAt: "生成时间" };

const stateBadge: Record<string, string> = {
  pending: "bg-neutral-100 text-neutral-600 border-black/5",
  running: "bg-amber-50 text-amber-700 border-amber-200",
  generated: "bg-emerald-50 text-emerald-700 border-emerald-200",
};
const stateDot: Record<string, string> = { pending: "bg-neutral-400", running: "bg-amber-500", generated: "bg-emerald-500" };
const stateText: Record<string, string> = { pending: "未生成", running: "生成中", generated: "已生成" };

// —— 栏目设置的 localStorage 存储（useSyncExternalStore：SSR 给默认列，客户端读缓存快照，无 effect setState） ——
const colCache = new Map<string, Record<ColKey, boolean>>();
const colListeners = new Set<() => void>();
const emitCols = () => colListeners.forEach((l) => l());

function readCols(key: string): Record<ColKey, boolean> {
  const cached = colCache.get(key);
  if (cached) return cached;
  let v = DEFAULT_COLS;
  try {
    const raw = window.localStorage.getItem(key);
    if (raw) v = { ...DEFAULT_COLS, ...(JSON.parse(raw) as Record<ColKey, boolean>) };
  } catch {
    // 忽略坏数据，按默认列显示
  }
  colCache.set(key, v);
  return v;
}

function writeCols(key: string, v: Record<ColKey, boolean>) {
  colCache.set(key, v);
  putSetting(key, JSON.stringify(v));
  emitCols();
}

function subscribeCols(cb: () => void) {
  colListeners.add(cb);
  return () => colListeners.delete(cb);
}

const isGenerated = (f: ManageRow) => f.hasMapping || f.generatedAt != null;

/** 排序图标：未排序 ChevronsUpDown，升序 ArrowUp，降序 ArrowDown，自定义 ListOrdered */
function SortIcon({ dir, custom = false }: { dir: SortDir | null; custom?: boolean }) {
  if (custom) return <ListOrdered className="size-4 text-neutral-900" strokeWidth={2} />;
  if (!dir) return <ChevronsUpDown className="size-4 text-neutral-400" strokeWidth={2} />;
  return dir === "asc" ? <ArrowUp className="size-4 text-neutral-900" strokeWidth={2} /> : <ArrowDown className="size-4 text-neutral-900" strokeWidth={2} />;
}

function HeadSortButton({
  label,
  dir,
  custom = false,
  onClick,
}: {
  label: string;
  dir: SortDir | null;
  custom?: boolean;
  onClick: (e: React.MouseEvent) => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1.5 text-sm font-semibold text-neutral-900 transition-colors hover:text-neutral-700"
    >
      {label}
      <SortIcon dir={dir} custom={custom} />
    </button>
  );
}

function TimeCell({ value }: { value: string | null }) {
  return (
    <div className="flex w-full items-center justify-center text-sm font-normal text-neutral-800 tabular-nums">
      {value ? (
        <Tooltip>
          <TooltipTrigger render={<span className="block cursor-default text-neutral-600">{formatManageTime(value)}</span>} />
          <LightTipContent side="top" sideOffset={8} className="text-[13px] font-normal tabular-nums">
            {formatFullTime(value)}
          </LightTipContent>
        </Tooltip>
      ) : (
        <span className="text-neutral-300">—</span>
      )}
    </div>
  );
}

function CheckCell({ checked, indeterminate = false, disabled, onChange, label }: { checked: boolean; indeterminate?: boolean; disabled?: boolean; onChange: () => void; label: string }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={indeterminate ? "mixed" : checked}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
      className={cn(
        "flex size-4 shrink-0 items-center justify-center rounded border-[0.5px] transition-colors",
        checked || indeterminate ? "border-neutral-700 bg-neutral-700 text-white" : "border-black/20 bg-white hover:border-neutral-400",
        disabled && "cursor-not-allowed opacity-50",
      )}
    >
      {indeterminate ? <Minus className="size-3" /> : checked ? <Check className="size-3" /> : null}
    </button>
  );
}

function ToolbarButton({
  label,
  onClick,
  disabled,
  children,
  variant = "outline",
  iconOnly = false,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
  variant?: "outline" | "primary" | "ghost";
  iconOnly?: boolean;
}) {
  const button = (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "inline-flex h-8 items-center justify-center gap-2 rounded-lg text-sm font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-50",
        iconOnly ? "size-8" : "px-3",
        variant === "primary" && "border border-neutral-900 bg-neutral-900 text-white shadow-xs hover:bg-neutral-800",
        variant === "outline" && "border border-black/10 bg-white text-neutral-900 shadow-xs hover:bg-neutral-50",
        variant === "ghost" && "text-neutral-500 hover:bg-neutral-50 hover:text-neutral-700",
      )}
    >
      {children}
      {iconOnly ? null : <span>{label}</span>}
    </button>
  );
  if (!iconOnly) return button;
  return (
    <Tip label={label}>
      <span className="inline-flex shrink-0" aria-label={label}>
        {button}
      </span>
    </Tip>
  );
}

/**
 * 课件管理表格（工作台「课件管理」标签与 /learn-demo 演示页共用）：
 * 默认四列（名称 / 状态 / 上传时间 / 生成时间），左侧常驻复选框；
 * 工具栏支持搜索、批量生成 / 批量删除、栏目设置与上传，底部分页；
 * 名称与两个时间列可排序；删除为普通确认卡（只移除课件，知识点保留）。
 */
export function ManagePage<Row extends ManageRow>({
  files,
  uploading,
  courseId,
  busy,
  runningIds,
  onUploadPick,
  onOpenFile,
  onBatchGenerate,
  onDeleteFiles,
  onWatchLive,
  contentOverride,
}: {
  files: Row[];
  uploading: boolean;
  /** localStorage 栏目设置键的课程段 */
  courseId: number;
  /** 生成进行中：锁定选择、删除与行点击；生成钮在提供 onWatchLive 时转为直播入口 */
  busy: boolean;
  /** 正在生成的课件 id，对应行显示「生成中」 */
  runningIds: ReadonlySet<number>;
  onUploadPick: (files: File[]) => void;
  onOpenFile: (f: Row) => void;
  onBatchGenerate: (files: Row[]) => void;
  onDeleteFiles: (files: Row[]) => void;
  /** 运行中「生成」钮的直播入口：提供时按钮可点并跳直播；不提供（演示页）保持禁用 */
  onWatchLive?: () => void;
  /** 传入时用它在表格原位渲染（生成流程直播） */
  contentOverride?: ReactNode;
}) {
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);

  // —— 排序：偏好按课程持久化并与侧栏共用（courseware-sort），管理页改排序 → 侧栏顺序随动 ——
  const sort = useSyncExternalStore(subscribeCoursewareSort, () => readCoursewareSort(courseId), () => DEFAULT_SORT);
  // 自定义顺序原文：与排序偏好同一批 listeners，管理页/侧栏/生成顺序三处同步
  const customHint = useSyncExternalStore(subscribeCoursewareSort, () => readCoursewareCustom(courseId), () => "");
  const toggleSort = (key: SortKey) => {
    writeCoursewareSort(courseId, key, sort);
  };

  // —— 自定义排序：名称列头右键弹输入面板（纯代码：比较函数表达式），保存后图标换成 ListOrdered；
  //    切回名称/时间排序后代码保留，再保存即恢复 ——
  const [customPanel, setCustomPanel] = useState<{ x: number; y: number } | null>(null);
  const [customDraft, setCustomDraft] = useState("");
  const [customError, setCustomError] = useState(false);
  const customInputRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!customPanel) return;
    const close = (e: MouseEvent) => {
      if ((e.target as HTMLElement).closest("[data-custom-sort-panel]")) return;
      setCustomPanel(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setCustomPanel(null);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [customPanel]);
  useEffect(() => {
    if (customPanel) customInputRef.current?.focus();
  }, [customPanel]);
  const saveCustomSort = () => {
    const text = customDraft.trim();
    if (text && !compileCoursewareCompare<Row>(text)) {
      setCustomError(true);
      return;
    }
    setCustomError(false);
    writeCoursewareCustom(courseId, text);
    if (text) writeCoursewareSort(courseId, "custom");
    else if (sort.key === "custom") writeCoursewareSort(courseId, "name");
    setCustomPanel(null);
  };

  // —— 栏目设置：按课程存 localStorage；隐藏排序列时清排序，上传时间不可用则回退名称升序 ——
  const lsKey = `courseware-manage-columns:${courseId}`;
  const cols = useSyncExternalStore(subscribeCols, () => readCols(lsKey), () => DEFAULT_COLS);
  const setCol = (k: ColKey, on: boolean) => {
    const next = { ...cols, [k]: on };
    writeCols(lsKey, next);
    if (!on && ((k === "uploadedAt" && sort.key === "uploadedAt") || (k === "generatedAt" && sort.key === "generatedAt"))) {
      writeCoursewareSort(courseId, next.uploadedAt ? "uploadedAt" : "name");
    }
  };
  const resetCols = () => {
    writeCols(lsKey, DEFAULT_COLS);
    writeCoursewareSort(courseId, "uploadedAt");
  };

  // —— 排序计算：共享比较器（与侧栏同一份）；custom 为面板保存的比较函数代码，编译失败回退名称自然序 ——
  const compare = useMemo(() => compileCoursewareCompare<Row>(customHint) ?? undefined, [customHint]);
  const sorted = useMemo(() => sortCourseware(files, sort, compare), [files, sort, compare]);

  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [deleteAsk, setDeleteAsk] = useState<Row[] | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [viewHydrated, setViewHydrated] = useState(false);
  const manageMemoryKey = `learn-manage-position:${courseId}`;

  useEffect(() => {
    const memory = readSessionMemory<{ query?: string; page?: number; pageSize?: number }>(manageMemoryKey);
    if (memory) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (typeof memory.query === "string") setQuery(memory.query);
      if (Number.isInteger(memory.page) && (memory.page ?? 0) > 0) setPage(memory.page!);
      if (memory.pageSize && [10, 20, 25, 30, 40, 50].includes(memory.pageSize)) setPageSize(memory.pageSize);
    }
    setViewHydrated(true);
  }, [manageMemoryKey]);

  useEffect(() => {
    if (viewHydrated) writeSessionMemory(manageMemoryKey, { query, page, pageSize });
  }, [manageMemoryKey, page, pageSize, query, viewHydrated]);

  const scrollRef = useScrollMemory(`${manageMemoryKey}:scroll`, !contentOverride);
  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    return q ? sorted.filter((f) => f.name.toLocaleLowerCase().includes(q)) : sorted;
  }, [query, sorted]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const paged = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const picked = sorted.filter((f) => selected.has(f.id));

  const toggleRow = (id: number) => {
    if (busy) return;
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const toggleAll = () => {
    if (busy) return;
    setSelected((prev) => {
      const next = new Set(prev);
      const all = paged.length > 0 && paged.every((f) => next.has(f.id));
      for (const f of paged) {
        if (all) next.delete(f.id);
        else next.add(f.id);
      }
      return next;
    });
  };

  const askDelete = () => {
    if (busy || !picked.length) return;
    setDeleteAsk(picked);
  };
  const confirmDelete = () => {
    const list = deleteAsk;
    setDeleteAsk(null);
    setSelected(new Set());
    if (list?.length) onDeleteFiles(list);
  };
  const deleteAskCopy = (() => {
    if (!deleteAsk) return "";
    if (deleteAsk.length === 1 && !deleteAsk.some(isGenerated)) return `删除「${deleteAsk[0].name}」？删除后无法恢复。`;
    return (
      <>
        将移除 <span className="font-semibold text-red-600">{deleteAsk.length}</span> 个课件，已生成的复习内容会保留。
      </>
    );
  })();

  const allChecked = paged.length > 0 && paged.every((f) => selected.has(f.id));
  const someChecked = paged.some((f) => selected.has(f.id)) && !allChecked;
  const gridColumns = [
    "32px",
    "minmax(184px, 2fr)",
    cols.status ? "minmax(96px, 1fr)" : "",
    cols.uploadedAt ? "minmax(124px, 1.25fr)" : "",
    cols.generatedAt ? "minmax(124px, 1.25fr)" : "",
  ].filter(Boolean).join(" ");
  const tableMinWidth = 32 + 184 + (cols.status ? 96 : 0) + (cols.uploadedAt ? 124 : 0) + (cols.generatedAt ? 124 : 0);

  return (
    <div
      ref={scrollRef}
      className="flex h-full flex-col overflow-y-auto bg-white px-4 py-5 [scrollbar-gutter:stable] sm:px-6 sm:py-6"
      onDragEnter={(e) => {
        e.preventDefault();
        dragDepth.current++;
        setDragging(true);
      }}
      onDragOver={(e) => e.preventDefault()}
      onDragLeave={() => {
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        dragDepth.current = 0;
        setDragging(false);
        void onUploadPick(Array.from(e.dataTransfer.files ?? []));
      }}
    >
      <div className="flex h-8 items-center justify-between gap-2">
        <h2 className="text-2xl font-semibold tracking-tight text-[#171717]">课件管理</h2>
      </div>

      <input
        ref={uploadInputRef}
        type="file"
        accept={COURSEWARE_ACCEPT}
        multiple
        className="hidden"
        onChange={(e) => {
          onUploadPick(Array.from(e.target.files ?? []));
          e.target.value = "";
        }}
      />

      {contentOverride ? (
        <div className="mt-4 min-h-0 flex-1">{contentOverride}</div>
      ) : (
        <div className="mt-6 flex min-h-0 flex-1 flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <input
                type="search"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="搜索文件..."
                aria-label="搜索文件"
                className="h-8 w-[180px] shrink-0 rounded-md border-[0.5px] border-black/10 bg-white px-3 text-sm text-neutral-900 shadow-xs outline-none transition-colors placeholder:text-neutral-400 focus:border-neutral-400 sm:w-[250px]"
              />
              <ToolbarButton
                label={busy && onWatchLive ? "查看生成直播" : "生成"}
                onClick={() => (busy && onWatchLive ? onWatchLive() : onBatchGenerate(picked))}
                disabled={busy ? !onWatchLive : !picked.length}
                iconOnly
              >
                {busy && !onWatchLive ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Sparkles className={cn("size-4 text-amber-500", busy && "motion-safe:animate-[wand-wiggle_0.9s_ease-in-out_infinite]")} />
                )}
              </ToolbarButton>
              <ToolbarButton label="删除" onClick={askDelete} disabled={busy || !picked.length} iconOnly>
                <Trash2 className="size-4 text-red-500" />
              </ToolbarButton>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Tip label="栏目设置">
                <div className="flex shrink-0">
                  <Popover
                    summary={<Settings2 className="size-4" />}
                    summaryClass="flex size-8 items-center justify-center rounded-md border-[0.5px] border-black/10 bg-white text-neutral-900 shadow-xs transition-colors hover:bg-neutral-50"
                    summaryAriaLabel="栏目设置"
                    portal
                    panelClass="w-44 p-1.5"
                  >
                    {() => (
                      <div>
                        {(Object.keys(COL_LABELS) as ColKey[]).map((k) => (
                          <button
                            key={k}
                            type="button"
                            role="checkbox"
                            aria-checked={cols[k]}
                            onClick={() => setCol(k, !cols[k])}
                            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-[13px] text-neutral-700 transition-colors hover:bg-neutral-50"
                          >
                            <CheckCell checked={cols[k]} onChange={() => setCol(k, !cols[k])} label={`显示${COL_LABELS[k]}列`} />
                            {COL_LABELS[k]}
                          </button>
                        ))}
                        <div className="mt-1 border-t border-neutral-100 pt-1">
                          <ToolbarButton label="恢复默认" onClick={resetCols} variant="ghost" iconOnly>
                            <RotateCcw className="size-3.5" />
                          </ToolbarButton>
                        </div>
                      </div>
                    )}
                  </Popover>
                </div>
              </Tip>
              <ShimmerButton onClick={() => uploadInputRef.current?.click()} disabled={uploading || busy} aria-label={uploading ? "正在上传" : "上传课件"}>
                {uploading ? <Loader2 size={15} className="animate-spin" /> : <Upload size={15} />}
                {uploading ? "正在上传" : "上传课件"}
              </ShimmerButton>
            </div>
          </div>

          {files.length === 0 ? (
            /* 空态：整页虚线拖放区 */
            <button
              type="button"
              onClick={() => uploadInputRef.current?.click()}
              className={cn(
                "m-6 flex flex-1 cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed transition-colors",
                dragging ? "border-neutral-400 bg-neutral-100" : "border-neutral-300 bg-white",
              )}
            >
              <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-neutral-100 text-neutral-400">
                {uploading ? <Loader2 className="size-5 animate-spin" /> : <BookOpen className="size-5" />}
              </span>
              <p className="text-[13px] font-medium text-neutral-700">{uploading ? "正在上传" : "还没有课件，请上传"}</p>
            </button>
          ) : (
            <>
              <div className="overflow-x-auto rounded-md border-[0.5px] border-black/10 bg-white">
                {/* 表头 */}
                <div
                  className="grid h-10 items-center border-b border-neutral-100 bg-neutral-50/60 text-sm font-semibold text-neutral-900"
                  style={{ gridTemplateColumns: gridColumns, minWidth: tableMinWidth }}
                >
                  <div className="flex items-center justify-center">
                    <CheckCell checked={allChecked} indeterminate={someChecked} disabled={busy || !paged.length} onChange={toggleAll} label="全选本页课件" />
                  </div>
                  <span className="flex min-w-0 items-center px-4">
                    <HeadSortButton
                      label="名称"
                      dir={sort.key === "name" ? sort.dir : null}
                      custom={sort.key === "custom"}
                      onClick={(e) => {
                        // 左键三态循环（起点为降序）：降序 → 升序 → 自定义（弹面板预填已存代码）→ 降序
                        if (sort.key === "name" && sort.dir === "desc") {
                          writeCoursewareSort(courseId, "name", sort);
                        } else if (sort.key === "name" && sort.dir === "asc") {
                          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                          setCustomDraft(readCoursewareCustom(courseId));
                          writeCoursewareSort(courseId, "custom", sort);
                          setCustomPanel({ x: r.left, y: r.bottom + 6 });
                        } else {
                          // 从自定义或其它排序键进入：回到循环起点降序
                          writeCoursewareSort(courseId, "name", { key: "name", dir: "asc" });
                          setCustomPanel(null);
                        }
                      }}
                    />
                  </span>
                  {cols.status ? <span className="flex items-center justify-center px-4">状态</span> : null}
                  {cols.uploadedAt ? (
                    <span className="flex items-center justify-center px-4">
                      <HeadSortButton label="上传时间" dir={sort.key === "uploadedAt" ? sort.dir : null} onClick={() => toggleSort("uploadedAt")} />
                    </span>
                  ) : null}
                  {cols.generatedAt ? (
                    <span className="flex items-center justify-center px-4">
                      <HeadSortButton label="生成时间" dir={sort.key === "generatedAt" ? sort.dir : null} onClick={() => toggleSort("generatedAt")} />
                    </span>
                  ) : null}
                </div>
                {paged.map((f) => {
                  const running = runningIds.has(f.id);
                  const state = running ? "running" : isGenerated(f) ? "generated" : "pending";
                  return (
                    <div
                      key={f.id}
                      className={cn(
                        "group grid h-[52px] items-center border-t border-neutral-100 transition-colors hover:bg-neutral-50 [&:nth-child(2)]:border-t-0",
                        selected.has(f.id) && "bg-neutral-50",
                      )}
                      style={{ gridTemplateColumns: gridColumns, minWidth: tableMinWidth }}
                    >
                      <div className="flex items-center justify-center">
                        <CheckCell checked={selected.has(f.id)} disabled={busy} onChange={() => toggleRow(f.id)} label={`选择课件：${f.name}`} />
                      </div>
                      {/* 名称：文件类型图标 + 文件名，单行截断 */}
                      <div className="flex min-w-0 items-center gap-2.5 px-4">
                        <FileTypeIcon ext={f.ext} size={16} />
                        <button
                          type="button"
                          onClick={() => onOpenFile(f)}
                          disabled={busy}
                          className="block min-w-0 flex-1 truncate text-left text-[14px] font-medium text-[#171717] hover:underline disabled:cursor-not-allowed disabled:text-neutral-400 disabled:hover:no-underline"
                        >
                          {f.name}
                        </button>
                      </div>
                      {/* 状态：紧凑徽标（淡底细边框圆点 + 文字） */}
                      {cols.status ? (
                        <div className="flex w-full items-center justify-center px-2">
                          <span className={cn("inline-flex shrink-0 items-center gap-1.5 rounded-full border-[0.5px] px-2 py-0.5 text-[12px] font-medium whitespace-nowrap", stateBadge[state])}>
                            <span className={cn("size-1.5 rounded-full", stateDot[state], running && "animate-pulse")} />
                            {stateText[state]}
                          </span>
                        </div>
                      ) : null}
                      {/* 时间：固定列居中，仅有值时显示完整时间浮卡 */}
                      {cols.uploadedAt ? <TimeCell value={f.uploadedAt} /> : null}
                      {cols.generatedAt ? <TimeCell value={f.generatedAt} /> : null}
                    </div>
                  );
                })}
                {paged.length === 0 ? (
                  <div className="flex h-[52px] items-center justify-center text-sm text-neutral-400" style={{ minWidth: tableMinWidth }}>
                    没有匹配的课件
                  </div>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 px-2 sm:flex-nowrap sm:gap-0">
                <span className="flex-1 text-sm font-normal text-neutral-500 tabular-nums">已选 {picked.length} / {files.length} 项</span>
                <div className="flex flex-wrap items-center gap-6 lg:gap-8">
                  <div className="flex items-center gap-2 text-sm font-medium text-neutral-900">
                    <span>每页行数</span>
                    <Select.Root
                      value={pageSize}
                      onValueChange={(value) => {
                        if (value == null) return;
                        setPageSize(value);
                        setPage(1);
                      }}
                      modal={false}
                    >
                      <Select.Trigger
                        aria-label="每页行数"
                        className="flex h-9 w-[70px] items-center justify-between gap-1 rounded-[8px] border border-black/10 bg-white py-2 pl-3 pr-2 text-sm font-normal text-neutral-900 shadow-xs outline-none focus:border-neutral-400"
                      >
                        <Select.Value />
                        <Select.Icon>
                          <ChevronDown className="size-4 text-neutral-500 opacity-50" strokeWidth={2} />
                        </Select.Icon>
                      </Select.Trigger>
                      <Select.Portal>
                        <Select.Positioner side="top" align="center" alignItemWithTrigger={false} sideOffset={4}>
                          <Select.Popup className="z-50 min-w-32 origin-[var(--transform-origin)] overflow-hidden rounded-[8px] border border-neutral-200 bg-white text-neutral-900 shadow-md duration-150 ease-[ease] data-[open]:animate-in data-[open]:fade-in-0 data-[open]:zoom-in-95 data-[side=top]:slide-in-from-bottom-2 data-[closed]:animate-out data-[closed]:fade-out-0 data-[closed]:zoom-out-95">
                            <Select.List className="max-h-[min(20rem,var(--available-height))] overflow-y-auto p-1">
                              {[5, 10, 15, 20, 25].map((n) => (
                                <Select.Item
                                  key={n}
                                  value={n}
                                  className="relative flex h-8 w-full cursor-default select-none items-center rounded-[6px] py-1.5 pr-8 pl-2 text-sm text-neutral-900 outline-none data-[highlighted]:bg-neutral-100 data-[selected]:bg-neutral-100"
                                >
                                  <Select.ItemText>{n}</Select.ItemText>
                                  <Select.ItemIndicator className="absolute right-2 flex size-4 items-center justify-center text-neutral-600">
                                    <Check className="size-4" strokeWidth={2} />
                                  </Select.ItemIndicator>
                                </Select.Item>
                              ))}
                            </Select.List>
                          </Select.Popup>
                        </Select.Positioner>
                      </Select.Portal>
                    </Select.Root>
                  </div>
                  <span className="flex w-[100px] justify-center text-sm font-medium text-neutral-900 tabular-nums">第 {currentPage} / {pageCount} 页</span>
                  <div className="flex items-center gap-2">
                    <ToolbarButton label="第一页" onClick={() => setPage(1)} disabled={currentPage <= 1} iconOnly>
                      <ChevronsLeft className="size-4" />
                    </ToolbarButton>
                    <ToolbarButton label="上一页" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={currentPage <= 1} iconOnly>
                      <ChevronLeft className="size-4" />
                    </ToolbarButton>
                    <ToolbarButton label="下一页" onClick={() => setPage((p) => Math.min(pageCount, p + 1))} disabled={currentPage >= pageCount} iconOnly>
                      <ChevronRight className="size-4" />
                    </ToolbarButton>
                    <ToolbarButton label="最后一页" onClick={() => setPage(pageCount)} disabled={currentPage >= pageCount} iconOnly>
                      <ChevronsRight className="size-4" />
                    </ToolbarButton>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* 删除课件：普通确认卡（只移除课件，对应知识点保留） */}
      <ConfirmDialog
        open={deleteAsk != null}
        tone="danger"
        title="删除课件"
        description={deleteAskCopy}
        confirmText="删除课件"
        onCancel={() => setDeleteAsk(null)}
        onConfirm={confirmDelete}
      />

      {/* 自定义排序输入面板：名称列头右键唤起，portal 逃出表格滚动容器裁剪 */}
      {customPanel &&
        createPortal(
          <div
            data-custom-sort-panel
            className="fixed z-50 w-72 rounded-xl border-[0.5px] border-black/10 bg-white p-3 shadow-lg"
            style={{ top: customPanel.y, left: Math.min(customPanel.x, window.innerWidth - 300) }}
          >
            <div className="text-[13px] font-semibold text-neutral-800">自定义顺序</div>
            <p className="mt-1 text-[11.5px] leading-4 text-neutral-500">JavaScript：a、b 为课件（a.name 为文件名）</p>
            <textarea
              ref={customInputRef}
              value={customDraft}
              onChange={(e) => {
                setCustomDraft(e.target.value);
                setCustomError(false);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  saveCustomSort();
                }
              }}
              rows={3}
              spellCheck={false}
              placeholder={"function userSort(a, b) {\n  return a.id - b.id;\n}"}
              className="min-h-[72px] w-full resize-y rounded-md border-[0.5px] border-black/15 px-2 py-1.5 font-mono text-[12px] leading-5 outline-none transition-colors focus:border-neutral-400"
            />
            {customError ? <p className="mt-1 text-[11.5px] leading-4 text-red-500">无法解析，需要定义 userSort(a, b) 函数</p> : null}
            <div className="mt-2 flex justify-end gap-1.5">
              {sort.key === "custom" || readCoursewareCustom(courseId) ? (
                <button
                  type="button"
                  onClick={() => {
                    writeCoursewareCustom(courseId, "");
                    setCustomDraft("");
                    if (sort.key === "custom") writeCoursewareSort(courseId, "name");
                    setCustomPanel(null);
                  }}
                  aria-label="重置排序"
                  title="重置排序"
                  className="flex size-7 items-center justify-center rounded-lg text-neutral-500 transition-colors hover:bg-neutral-50 hover:text-neutral-700"
                >
                  <RotateCcw size={13} />
                </button>
              ) : null}
              <button
                type="button"
                onClick={saveCustomSort}
                className="inline-flex h-7 items-center gap-0.5 rounded-lg border border-black/10 bg-white px-2 text-[12px] font-medium text-neutral-900 shadow-xs transition-colors hover:bg-neutral-50"
              >
                <ListOrdered size={13} className="text-neutral-800" />
                排序
              </button>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
