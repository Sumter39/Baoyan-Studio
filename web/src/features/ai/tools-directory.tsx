"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import {
  Boxes,
  Braces,
  BriefcaseBusiness,
  ChevronRight,
  File,
  FilePenLine,
  FolderOpen,
  GitCommit,
  Grid2X2,
  Hash,
  List,
  ListChecks,
  ListTree,
  Mail,
  MailSearch,
  MessageCircleQuestion,
  Paperclip,
  ScanText,
  Search,
  SearchX,
  ShieldCheck,
  Trophy,
  UserRound,
  Wrench,
  X,
} from "lucide-react";
import { Dropdown } from "@/components/ui/dropdown";
import { CoursePagination } from "@/features/courses/home/course-pagination";
import { Input } from "@/components/ui/input";
import { Tip } from "@/components/ui/tooltip";
import { putSetting } from "@/lib/synced-storage";
import { cn } from "@/lib/utils";
import { AI_TOOLS_VIEW_KEY, parseToolView, type ToolViewMode } from "./tools-view-prefs";
import type { AiToolAccess, AiToolGroup, AiToolKind } from "@/lib/ai/tool-meta";

export type ToolMountScene = { key: string; label: string };
export type ToolDirectoryItem = {
  id: string;
  label: string;
  desc: string;
  group: AiToolGroup;
  access: AiToolAccess;
  kind: AiToolKind;
  input: string;
  description: string;
  mountScenes: ToolMountScene[];
  mountNote?: string;
};

type AccessFilter = "all" | "只读" | "写入" | "流程";
type GroupFilter = "全部" | ToolDirectoryItem["group"];

const GROUPS: GroupFilter[] = ["全部", "AI 文书", "导师", "课程学习", "通用"];
const ACCESS_LABELS: Record<AccessFilter, string> = { all: "全部", 只读: "只读", 写入: "写入", 流程: "流程" };

const toolIcon = (id: string, size = 17) => {
  if (id === "get_profile") return <UserRound size={size} strokeWidth={1.7} />;
  if (id === "search_experiences") return <BriefcaseBusiness size={size} strokeWidth={1.7} />;
  if (id === "search_awards") return <Trophy size={size} strokeWidth={1.7} />;
  if (id === "search_materials") return <FolderOpen size={size} strokeWidth={1.7} />;
  if (id === "search_mails") return <Mail size={size} strokeWidth={1.7} />;
  if (id === "read_attachment") return <Paperclip size={size} strokeWidth={1.7} />;
  if (id === "write_doc") return <FilePenLine size={size} strokeWidth={1.7} />;
  if (id === "ask_user") return <MessageCircleQuestion size={size} strokeWidth={1.7} />;
  if (id === "submit") return <MailSearch size={size} strokeWidth={1.7} />;
  if (id === "write_chapter") return <FilePenLine size={size} strokeWidth={1.7} />;
  if (id === "generate_quiz_questions") return <ListChecks size={size} strokeWidth={1.7} />;
  if (id === "parse_courseware") return <File size={size} strokeWidth={1.7} />;
  if (id === "plan_review") return <ListTree size={size} strokeWidth={1.7} />;
  if (id === "write_section") return <FilePenLine size={size} strokeWidth={1.7} />;
  if (id === "batch_commit") return <GitCommit size={size} strokeWidth={1.7} />;
  if (id === "vision-transcribe") return <ScanText size={size} strokeWidth={1.7} />;
  return <Wrench size={size} strokeWidth={1.7} />;
};

export function ToolsDirectory({ tools, initialView }: { tools: ToolDirectoryItem[]; initialView: ToolViewMode }) {
  const [query, setQuery] = useState("");
  const [access, setAccess] = useState<AccessFilter>("all");
  const [group, setGroup] = useState<GroupFilter>("全部");
  const [view, setView] = useState<ToolViewMode>(initialView);
  const [page, setPage] = useState(1);
  const [pageSizes, setPageSizes] = useState<Record<ToolViewMode, number>>({ grid: 9, list: 10 });
  const pageSize = pageSizes[view];
  const [selectedTool, setSelectedTool] = useState<ToolDirectoryItem | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const directoryRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const closeTimerRef = useRef(0);
  const viewDirtyRef = useRef(false);

  const filteredTools = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return tools.filter((tool) => {
      if (group !== "全部" && tool.group !== group) return false;
      if (access !== "all" && tool.access !== access) return false;
      if (keyword && !`${tool.label} ${tool.desc} ${tool.group} ${tool.kind} ${tool.id}`.toLowerCase().includes(keyword)) return false;
      return true;
    });
  }, [tools, query, access, group]);

  const pageCount = Math.max(1, Math.ceil(filteredTools.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pagedTools = filteredTools.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  useEffect(() => {
    putSetting(AI_TOOLS_VIEW_KEY, view);
  }, [view]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== AI_TOOLS_VIEW_KEY || viewDirtyRef.current) return;
      setView(parseToolView(event.newValue));
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const changeView = (next: ToolViewMode) => {
    if (next === view) return;
    viewDirtyRef.current = true;
    setPage(1);
    const update = () => flushSync(() => setView(next));
    const startViewTransition = (document as Document & { startViewTransition?: (callback: () => void) => unknown }).startViewTransition;
    if (!startViewTransition || window.matchMedia("(prefers-reduced-motion: reduce)").matches) update();
    else startViewTransition.call(document, update);
  };

  const closeTool = useCallback(() => {
    if (!drawerOpen || closing) return;
    setClosing(true);
    setDrawerOpen(false);
    closeTimerRef.current = window.setTimeout(() => {
      setSelectedTool(null);
      setClosing(false);
      triggerRef.current?.focus();
    }, 180);
  }, [drawerOpen, closing]);

  useEffect(() => {
    if (!drawerOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeTool();
      if (event.key !== "Tab" || !panelRef.current) return;
      const focusable = [...panelRef.current.querySelectorAll<HTMLElement>('button, [href], input, [tabindex]:not([tabindex="-1"])')];
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [drawerOpen, closeTool]);

  useEffect(() => () => window.clearTimeout(closeTimerRef.current), []);

  const openTool = (tool: ToolDirectoryItem, trigger: HTMLButtonElement) => {
    window.clearTimeout(closeTimerRef.current);
    triggerRef.current = trigger;
    setSelectedTool(tool);
    setClosing(false);
    setDrawerOpen(true);
  };

  const resetFilters = () => {
    setQuery("");
    setAccess("all");
    setGroup("全部");
    setPage(1);
  };

  return (
    <div ref={directoryRef} className="flex w-full scroll-mt-24 flex-col gap-4">
      <section className="w-full rounded-2xl border border-border-subtle bg-white">
        <div className="flex flex-col gap-3 rounded-t-2xl p-3 xl:flex-row xl:items-center">
          <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto rounded-[10px] bg-neutral-100 p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {GROUPS.map((item) => (
              <GroupTab key={item} active={group === item} label={item} onClick={() => { setGroup(item); setPage(1); }} />
            ))}
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative min-w-0 flex-1 sm:w-[220px] sm:flex-none">
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
              <Input value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} placeholder="搜索" aria-label="搜索工具" className="h-9 pl-8 pr-3" />
            </div>
            <div className="min-w-[120px] flex-1 sm:flex-none">
              <Dropdown
                value={ACCESS_LABELS[access]}
                options={Object.values(ACCESS_LABELS)}
                placeholder="全部"
                onChange={(value) => { setAccess((Object.keys(ACCESS_LABELS) as AccessFilter[]).find((key) => ACCESS_LABELS[key] === value) ?? "all"); setPage(1); }}
              />
            </div>
            <div className="flex h-9 shrink-0 items-center rounded-lg border border-border-subtle bg-white p-1">
              <Tip label="卡片视图">
                <button type="button" aria-label="卡片视图" aria-pressed={view === "grid"} onClick={() => changeView("grid")} className={cn("flex size-7 items-center justify-center rounded-md transition-colors", view === "grid" ? "bg-neutral-100 text-neutral-800" : "text-neutral-500 hover:text-neutral-800")}>
                  <Grid2X2 size={14} />
                </button>
              </Tip>
              <Tip label="列表视图">
                <button type="button" aria-label="列表视图" aria-pressed={view === "list"} onClick={() => changeView("list")} className={cn("flex size-7 items-center justify-center rounded-md transition-colors", view === "list" ? "bg-neutral-100 text-neutral-800" : "text-neutral-500 hover:text-neutral-800")}>
                  <List size={15} />
                </button>
              </Tip>
            </div>
          </div>
        </div>

        {filteredTools.length ? (
          view === "grid" ? (
            <div className="grid grid-cols-1 gap-3 rounded-b-2xl border-t border-border-subtle bg-neutral-50/45 p-3 sm:grid-cols-2 xl:grid-cols-3">
              {pagedTools.map((tool) => (
                <button
                  key={tool.id}
                  type="button"
                  data-tool-id={tool.id}
                  onClick={(event) => openTool(tool, event.currentTarget)}
                  className="group flex min-h-[132px] flex-col rounded-xl border border-border-subtle bg-white p-4 text-left transition duration-200 hover:-translate-y-0.5 hover:border-neutral-300 hover:shadow-[0_8px_24px_rgba(0,0,0,0.05)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/30"
                >
                  <div className="flex items-start justify-between gap-3">
                    <ToolGlyph tool={tool} />
                    <AccessBadge access={tool.access} />
                  </div>
                  <h3 className="mt-3 truncate text-[13.5px] font-semibold leading-5 text-content-emphasis">{tool.label}</h3>
                  <p className="mt-1 truncate text-[12px] font-normal leading-5 text-neutral-600">{tool.desc}</p>
                </button>
              ))}
            </div>
          ) : (
            <div className="rounded-b-2xl border-t border-border-subtle overflow-hidden">
              {pagedTools.map((tool, index) => (
                <button
                  key={tool.id}
                  type="button"
                  data-tool-id={tool.id}
                  onClick={(event) => openTool(tool, event.currentTarget)}
                  className={cn(
                    "group grid min-h-[64px] w-full grid-cols-[36px_minmax(0,5fr)_minmax(0,8fr)_34px_16px] items-center gap-x-1 px-4 py-3 text-left transition-colors hover:bg-neutral-50/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500/30 sm:grid-cols-[36px_minmax(0,5fr)_minmax(0,8fr)_40px_16px] sm:gap-x-2 sm:px-5",
                    index < pagedTools.length - 1 && "border-b border-border-subtle",
                  )}
                >
                  <ToolGlyph tool={tool} compact />
                  <span className="min-w-0 flex-1 truncate text-[13.5px] font-semibold leading-5 text-content-emphasis">{tool.label}</span>
                  <span className="min-w-0 truncate text-left text-[12px] font-normal leading-5 text-neutral-600">{tool.desc}</span>
                  <span className="justify-self-center"><AccessBadge access={tool.access} /></span>
                  <ChevronRight size={15} className="col-start-5 shrink-0 justify-self-center text-neutral-400 transition-colors group-hover:text-neutral-700" />
                </button>
              ))}
            </div>
          )
        ) : (
          <div className="flex min-h-[220px] flex-col items-center justify-center rounded-b-2xl border-t border-border-subtle px-6 text-center">
            <SearchX size={20} strokeWidth={1.5} className="text-neutral-300" />
            <div className="mt-3 text-[13px] font-medium text-content-emphasis">没有匹配的工具</div>
            <button type="button" onClick={resetFilters} className="mt-3 h-8 rounded-lg border border-border-subtle px-3 text-[12px] font-medium text-neutral-600 transition hover:bg-neutral-50">清除筛选</button>
          </div>
        )}
      </section>

      <CoursePagination
        page={page}
        pageCount={pageCount}
        pageSize={pageSize}
        total={filteredTools.length}
        unit="项"
        pageSizeOptions={view === "grid" ? [9, 12, 15] : [5, 10, 15]}
        onPageChange={setPage}
        onPageSizeChange={(size) => { setPageSizes((current) => ({ ...current, [view]: size })); setPage(1); }}
      />

      {selectedTool ? createPortal(
        <div className={cn("fixed inset-0 z-[90] transition-opacity duration-200", drawerOpen ? "opacity-100" : "pointer-events-none opacity-0")} aria-hidden={!drawerOpen}>
          <div className="absolute inset-0 bg-black/20 backdrop-blur-[1px]" onClick={closeTool} />
          <div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="tool-drawer-title"
            className={cn("absolute right-0 top-0 flex h-dvh w-full flex-col border-l border-border-subtle bg-white shadow-[-16px_0_48px_rgba(0,0,0,0.12)] transition-transform duration-200 sm:max-w-[416px]", drawerOpen ? "translate-x-0" : "translate-x-full")}
          >
            <div className="flex items-start justify-between gap-4 border-b border-border-subtle px-5 py-4">
              <div className="flex min-w-0 items-center gap-3">
                <ToolGlyph tool={selectedTool} />
                <div className="min-w-0">
                  <div className="mb-1 text-[11.5px] font-semibold leading-5 text-blue-700" style={{ fontFamily: '"Times New Roman", "Songti SC", "STSong", "Noto Serif SC", "Source Han Serif SC", "SimSun", serif' }}>{selectedTool.group}</div>
                  <h2 id="tool-drawer-title" className="truncate text-[16.5px] font-semibold text-content-emphasis">{selectedTool.label}</h2>
                </div>
              </div>
              <Tip label="关闭">
                <button ref={closeRef} type="button" aria-label="关闭工具详情" onClick={closeTool} className="flex size-8 shrink-0 items-center justify-center rounded-lg text-neutral-400 transition hover:bg-neutral-100 hover:text-neutral-700"><X size={16} /></button>
              </Tip>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto bg-neutral-50/40 px-5 py-5">
              <p className="text-[13.5px] font-medium leading-6 text-neutral-800">{selectedTool.description}</p>
              <dl className="mt-5 overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)] divide-y divide-border-subtle">
                <DetailRow icon={<Boxes size={14} />} label="类型" value={selectedTool.kind} />
                <DetailRow icon={<Braces size={14} />} label="调用入参" value={selectedTool.input} />
                <DetailRow icon={<ShieldCheck size={14} />} label="访问权限" value={<AccessBadge access={selectedTool.access} className="px-2 py-1 text-[11.5px]" />} />
                <DetailRow icon={<Hash size={14} />} label="工具标识" value={<code className="rounded-md bg-neutral-100 px-2 py-1 font-mono text-[12px] font-medium text-neutral-800">{selectedTool.id}</code>} />
              </dl>
            </div>
            <footer className="shrink-0 border-t border-border-subtle bg-white px-5 py-4">
              <h3 className="text-[14px] font-semibold leading-5 text-content-emphasis">挂载场景</h3>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {selectedTool.mountScenes.length ? selectedTool.mountScenes.map((scene) => (
                  <span key={scene.key} className="inline-flex items-center rounded-md border border-blue-100 bg-blue-50 px-2 py-1 text-[12px] font-medium leading-4 text-blue-700">{scene.label}</span>
                )) : <span className="text-[12.5px] text-neutral-500">未挂载</span>}
              </div>
              {selectedTool.mountNote ? <p className="mt-2 text-[12px] leading-5 text-neutral-500">{selectedTool.mountNote}</p> : null}
            </footer>
          </div>
        </div>,
        document.body,
      ) : null}
    </div>
  );
}

function GroupTab({ active, label, onClick }: { active: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex h-7 shrink-0 items-center rounded-md px-3 text-[13px] leading-5 transition-all",
        active ? "bg-white font-semibold text-neutral-900 shadow-[0_1px_2px_rgba(0,0,0,0.08)]" : "font-normal text-neutral-600 hover:text-neutral-900",
      )}
    >
      {label}
    </button>
  );
}

function ToolGlyph({ tool, compact = false }: { tool: ToolDirectoryItem; compact?: boolean }) {
  return (
    <span className={cn("flex shrink-0 items-center justify-center rounded-[10px] border border-border-subtle bg-neutral-50 text-neutral-700", compact ? "size-9" : "size-10")}>
      {toolIcon(tool.id, compact ? 17 : 18)}
    </span>
  );
}

function AccessBadge({ access, className }: { access: ToolDirectoryItem["access"]; className?: string }) {
  return (
    <span data-access-badge className={cn("inline-flex shrink-0 rounded px-1.5 py-0.5 text-[10.5px] font-medium leading-none", access === "只读" ? "bg-neutral-100 text-neutral-600" : access === "写入" ? "bg-blue-50 text-blue-700" : "bg-amber-50 text-amber-700", className)}>
      {access}
    </span>
  );
}

function DetailRow({ label, value, icon }: { label: string; value: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <div className="flex min-h-[52px] items-center justify-between gap-4 px-4 py-2.5">
      <dt className="flex shrink-0 items-center gap-2 text-[13px] font-normal leading-5 text-neutral-700">
        {icon ? <span className="text-neutral-500">{icon}</span> : null}
        {label}
      </dt>
      <dd className="flex min-w-0 items-center justify-end text-right text-[13.5px] font-medium leading-5 text-content-emphasis">{value}</dd>
    </div>
  );
}
