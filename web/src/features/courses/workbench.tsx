"use client";

import { useRouter } from "next/navigation";
import {
  ChevronDown,
  CircleAlert,
  Download,
  FileText,
  FolderOpen,
  ListTree,
  Loader2,
  MessageSquare,
  NotebookPen,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Presentation,
  Star,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Popover } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { FigureMap } from "@/features/courses/md-view";
import { MarkdownView } from "@/features/courses/md-view";
import { ChatPane, type ChatMsg } from "@/features/courses/chat-pane";

export type WorkbenchChapter = { id: number; title: string; content: string };
export type WorkbenchFile = { id: number; name: string; ext: string; kind: string; size: number };

type QuizSub = "practice" | "wrong" | "fav";

type LearnTab =
  | { id: string; kind: "chapter"; refId: number; title: string }
  | { id: string; kind: "file"; refId: number; title: string; ext: string }
  | { id: string; kind: "quiz"; refId: QuizSub; title: string };

const QUIZ_ROWS: { sub: QuizSub; label: string; icon: typeof NotebookPen }[] = [
  { sub: "practice", label: "练习", icon: NotebookPen },
  { sub: "wrong", label: "错题", icon: CircleAlert },
  { sub: "fav", label: "收藏", icon: Star },
];

const QUIZ_TAB_TITLE: Record<QuizSub, string> = { practice: "练习", wrong: "错题", fav: "收藏" };

const tabId = {
  chapter: (id: number) => `chapter-${id}`,
  file: (id: number) => `file-${id}`,
  quiz: (sub: QuizSub) => `quiz-${sub}`,
};

/**
 * 课程工作台：左栏三组（章节 / 题集 / 课件）+ 中区浏览器式标签页（跨会话记忆，支持关闭其他/所有）+
 * 右栏章节辅助对话（NeoRead 式：内容与对话并排，上下文锁定当前章）。
 */
export function Workbench({
  course,
  chapters,
  files,
  chatByChapter,
}: {
  course: { id: number; name: string };
  chapters: WorkbenchChapter[];
  files: WorkbenchFile[];
  chatByChapter: Record<string, ChatMsg[]>;
}) {
  const router = useRouter();

  // 标签页：挂载先恢复 ls 记忆（校验章节/课件仍存在），没有记忆默认开第一章；
  // 持久化只在变更动作里同步写（StrictMode 双挂载下 effect 持久化会用过期 state 覆盖 ls）
  const tabsKey = `learn-tabs-${course.id}`;
  const [tabs, setTabs] = useState<LearnTab[]>([]);
  const [activeId, setActiveId] = useState("");

  function commit(next: LearnTab[], nextActive: string) {
    setTabs(next);
    setActiveId(nextActive);
    try {
      localStorage.setItem(tabsKey, JSON.stringify({ tabs: next, active: nextActive }));
    } catch {
      // 忽略写入失败
    }
  }

  const [railCollapsed, setRailCollapsed] = useState(false);
  const [wide, setWide] = useState(true);
  const [chatOpen, setChatOpen] = useState(true);
  const [uploading, setUploading] = useState(false);
  /** 各章对话消息（含本次会话新产生的）；流式回复单独放 streaming */
  const [chatState, setChatState] = useState<Record<number, ChatMsg[]>>(() => {
    const init: Record<number, ChatMsg[]> = {};
    for (const [k, v] of Object.entries(chatByChapter)) init[Number(k)] = v;
    return init;
  });
  const [streaming, setStreaming] = useState<{ chapterId: number; text: string } | null>(null);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const on = () => setWide(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);

  useEffect(() => {
    let restored: { tabs: LearnTab[]; active: string } | null = null;
    try {
      const raw = localStorage.getItem(tabsKey);
      if (raw) {
        const saved = JSON.parse(raw) as { tabs?: LearnTab[]; active?: string | null };
        const valid = (saved.tabs ?? []).filter((t) =>
          t.kind === "chapter"
            ? chapters.some((c) => c.id === t.refId)
            : t.kind === "file"
              ? files.some((f) => f.id === t.refId)
              : true,
        );
        if (valid.length) {
          restored = {
            tabs: valid,
            active: valid.some((t) => t.id === saved.active) ? saved.active! : valid[0].id,
          };
        }
      }
    } catch {
      // 坏数据当没有记忆处理
    }
    if (!restored && chapters[0]) {
      restored = {
        tabs: [{ id: tabId.chapter(chapters[0].id), kind: "chapter", refId: chapters[0].id, title: chapters[0].title }],
        active: tabId.chapter(chapters[0].id),
      };
    }
    // 挂载期一次性恢复 ls 记忆（外部系统初值回填，规则对这种场景误报）
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (restored) commit(restored.tabs, restored.active);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const chapterById = useMemo(() => new Map(chapters.map((c) => [c.id, c])), [chapters]);
  const fileById = useMemo(() => new Map(files.map((f) => [f.id, f])), [files]);
  const figureMap = useMemo<FigureMap>(() => {
    const map: FigureMap = {};
    for (const f of files) if (f.kind === "figure") map[f.name.toLowerCase()] = f.id;
    return map;
  }, [files]);
  const courseware = useMemo(() => files.filter((f) => f.kind === "courseware"), [files]);

  const active = tabs.find((t) => t.id === activeId) ?? null;
  const activeChapter = active?.kind === "chapter" ? chapterById.get(active.refId) : undefined;
  const chatVisible = !!activeChapter && chatOpen && wide;

  function openTab(t: LearnTab) {
    commit(tabs.some((x) => x.id === t.id) ? tabs : [...tabs, t], t.id);
  }
  const openChapter = (c: WorkbenchChapter) =>
    openTab({ id: tabId.chapter(c.id), kind: "chapter", refId: c.id, title: c.title });
  const openFile = (f: WorkbenchFile) =>
    openTab({ id: tabId.file(f.id), kind: "file", refId: f.id, title: f.name, ext: f.ext });
  const openQuiz = (sub: QuizSub) =>
    openTab({ id: tabId.quiz(sub), kind: "quiz", refId: sub, title: QUIZ_TAB_TITLE[sub] });

  function closeTab(id: string) {
    const idx = tabs.findIndex((t) => t.id === id);
    const next = tabs.filter((t) => t.id !== id);
    const nextActive =
      id === activeId ? (next[Math.min(idx, next.length - 1)]?.id ?? "") : activeId;
    commit(next, nextActive);
  }
  const closeOthers = () => {
    if (!active) return;
    commit(tabs.filter((t) => t.id === active.id), active.id);
  };
  const closeAll = () => commit([], "");

  const uploadInputRef = useRef<HTMLInputElement>(null);
  async function uploadCourseware(list: FileList | null) {
    if (!list?.length) return;
    const fd = new FormData();
    for (const f of Array.from(list)) fd.append("files", f);
    setUploading(true);
    try {
      const res = await fetch(`/api/learn/courses/${course.id}/files`, { method: "POST", body: fd });
      const j = (await res.json()) as {
        ok: boolean;
        created?: { id: number; name: string; ext: string }[];
        failed?: { name: string; error: string }[];
      };
      if (j.failed?.length) {
        toast.error(j.failed.map((f) => `${f.name}：${f.error}`).join("；"));
      }
      if (j.created?.length) {
        router.refresh();
        const added = j.created!.map((c) => ({ id: tabId.file(c.id), kind: "file" as const, refId: c.id, title: c.name, ext: c.ext }));
        commit([...tabs, ...added], added[0].id);
        toast.success(`已上传 ${j.created.length} 个课件`);
      }
    } catch {
      toast.error("上传失败");
    } finally {
      setUploading(false);
      if (uploadInputRef.current) uploadInputRef.current.value = "";
    }
  }

  async function sendChat(text: string) {
    if (active?.kind !== "chapter" || streaming) return;
    const chapterId = active.refId;
    setChatState((s) => ({
      ...s,
      [chapterId]: [...(s[chapterId] ?? []), { id: -Date.now(), role: "user", content: text }],
    }));
    setStreaming({ chapterId, text: "" });
    try {
      const res = await fetch("/api/learn/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chapterId, message: text }),
      });
      if (!res.ok || !res.body) {
        const j = (await res.json().catch(() => null)) as { error?: string } | null;
        toast.error(j?.error ?? "发送失败");
        setStreaming(null);
        return;
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let acc = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        acc += dec.decode(value, { stream: true });
        setStreaming({ chapterId, text: acc });
      }
      setChatState((s) => ({
        ...s,
        [chapterId]: [...(s[chapterId] ?? []), { id: -Date.now() - 1, role: "assistant", content: acc }],
      }));
      setStreaming(null);
    } catch {
      toast.error("网络中断");
      setStreaming(null);
    }
  }

  return (
    <TooltipProvider delay={300}>
      <div className="flex h-full overflow-hidden">
        {/* 左栏：章节 / 题集 / 课件 三组导航（可收成窄条） */}
        <div
          className={cn(
            "shrink-0 overflow-hidden transition-[width] duration-200 ease-out",
            railCollapsed ? "w-12" : "w-[248px]",
          )}
        >
          {railCollapsed ? (
            <RailCollapsed
              hasChapters={chapters.length > 0}
              onExpand={() => setRailCollapsed(false)}
            />
          ) : (
            <RailLeft
              course={course}
              chapters={chapters}
              courseware={courseware}
              active={active}
              uploading={uploading}
              onCollapse={() => setRailCollapsed(true)}
              onOpenChapter={openChapter}
              onOpenQuiz={openQuiz}
              onOpenFile={openFile}
              onUploadPick={(list) => void uploadCourseware(list)}
              uploadInputRef={uploadInputRef}
            />
          )}
        </div>

        {/* 中区：浏览器式标签页 + 内容（切标签不卸载，PDF 滚动位置保留） */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl border-[0.5px] border-black/10 bg-white shadow-xs">
          <TabStrip
            tabs={tabs}
            activeId={activeId}
            chatAvailable={active?.kind === "chapter"}
            chatOpen={chatOpen}
            onToggleChat={() => setChatOpen((v) => !v)}
            onSelect={(id) => commit(tabs, id)}
            onClose={closeTab}
            onCloseOthers={closeOthers}
            onCloseAll={closeAll}
          />
          <div className="min-h-0 flex-1">
            {tabs.map((t) => (
              <div key={t.id} className={cn("h-full", t.id === activeId ? "" : "hidden")}>
                {t.kind === "chapter" ? (
                  <ChapterView chapter={chapterById.get(t.refId)} figureMap={figureMap} />
                ) : t.kind === "file" ? (
                  <FileView file={fileById.get(t.refId)} />
                ) : (
                  <QuizPlaceholder sub={t.refId} />
                )}
              </div>
            ))}
            {tabs.length === 0 ? (
              <div className="flex h-full items-center justify-center text-[12px] text-neutral-400">
                从左侧打开章节或课件
              </div>
            ) : null}
          </div>
        </div>

        {/* 右栏：当前章的辅助对话（课件标签下让位给内容） */}
        {chatVisible && activeChapter ? (
          <aside className="ml-2 flex h-full w-[400px] shrink-0 flex-col overflow-hidden rounded-xl border-[0.5px] border-black/10 bg-white shadow-xs">
            <ChatPane
              chapterTitle={activeChapter.title}
              messages={chatState[activeChapter.id] ?? []}
              streamingText={streaming && streaming.chapterId === activeChapter.id ? streaming.text : null}
              busy={!!streaming}
              figureMap={figureMap}
              onSend={(text) => void sendChat(text)}
              onClose={() => setChatOpen(false)}
            />
          </aside>
        ) : null}
      </div>
    </TooltipProvider>
  );
}

function tabIcon(t: LearnTab) {
  if (t.kind === "chapter") return <ListTree className="h-3.5 w-3.5" />;
  if (t.kind === "quiz") return <NotebookPen className="h-3.5 w-3.5" />;
  return t.ext === "pptx" ? <Presentation className="h-3.5 w-3.5" /> : <FileText className="h-3.5 w-3.5" />;
}

/** 标签条：浏览器式 —— 激活页白底连内容区，中键关闭，右侧菜单关其他/所有 */
function TabStrip({
  tabs,
  activeId,
  chatAvailable,
  chatOpen,
  onToggleChat,
  onSelect,
  onClose,
  onCloseOthers,
  onCloseAll,
}: {
  tabs: LearnTab[];
  activeId: string;
  chatAvailable: boolean;
  chatOpen: boolean;
  onToggleChat: () => void;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  onCloseOthers: () => void;
  onCloseAll: () => void;
}) {
  return (
    <div className="flex h-10 shrink-0 items-stretch border-b border-neutral-150 bg-neutral-100/70 pr-1.5 pt-1.5">
      <div className="flex min-w-0 flex-1 items-end gap-1 overflow-x-auto pl-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {tabs.map((t) => {
          const on = t.id === activeId;
          return (
            <div
              key={t.id}
              role="tab"
              aria-selected={on}
              onClick={() => onSelect(t.id)}
              onAuxClick={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  onClose(t.id);
                }
              }}
              className={cn(
                "group flex h-[34px] min-w-0 max-w-[220px] shrink-0 cursor-pointer items-center gap-1.5 rounded-t-lg border px-2.5 text-[12px] transition-colors duration-150",
                on
                  ? "-mb-px border-neutral-150 border-b-transparent bg-white font-medium text-[#171717]"
                  : "border-transparent text-neutral-500 hover:bg-white/70 hover:text-neutral-800",
              )}
            >
              <span className={cn("shrink-0", on ? "text-neutral-500" : "text-neutral-400")}>{tabIcon(t)}</span>
              <span className="min-w-0 flex-1 truncate text-left">{t.title}</span>
              <button
                type="button"
                aria-label="关闭标签"
                onClick={(e) => {
                  e.stopPropagation();
                  onClose(t.id);
                }}
                className={cn(
                  "shrink-0 rounded p-0.5 text-neutral-400 transition-all duration-150 hover:bg-neutral-200 hover:text-neutral-700",
                  on ? "opacity-100" : "opacity-0 group-hover:opacity-100",
                )}
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          );
        })}
      </div>
      <div className="flex shrink-0 items-center gap-0.5 pb-0.5 pl-1.5">
        {chatAvailable ? (
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  aria-label={chatOpen ? "收起辅助对话" : "展开辅助对话"}
                  onClick={onToggleChat}
                  className={cn(
                    "flex h-7 w-7 items-center justify-center rounded-md transition-colors duration-150",
                    chatOpen
                      ? "bg-white text-neutral-800 shadow-[0_1px_2px_#00000008]"
                      : "text-neutral-400 hover:bg-white/70 hover:text-neutral-700",
                  )}
                />
              }
            >
              <MessageSquare className="h-3.5 w-3.5" />
            </TooltipTrigger>
            <TooltipContent>{chatOpen ? "收起辅助对话" : "展开辅助对话"}</TooltipContent>
          </Tooltip>
        ) : null}
        <Popover
          summary={<ChevronDown className="h-3.5 w-3.5" />}
          summaryAriaLabel="标签操作"
          summaryClass="flex h-7 w-7 items-center justify-center rounded-md text-neutral-400 transition-colors duration-150 hover:bg-white/70 hover:text-neutral-700"
          panelClass="w-36 py-1"
          portal={true}
        >
          {(close) => (
            <>
              <button
                type="button"
                disabled={tabs.length < 2}
                onClick={() => {
                  onCloseOthers();
                  close();
                }}
                className="w-full px-3 py-1.5 text-left text-[12px] text-neutral-700 transition-colors hover:bg-neutral-50 disabled:text-neutral-300 disabled:hover:bg-transparent"
              >
                关闭其他标签
              </button>
              <button
                type="button"
                disabled={!tabs.length}
                onClick={() => {
                  onCloseAll();
                  close();
                }}
                className="w-full px-3 py-1.5 text-left text-[12px] text-neutral-700 transition-colors hover:bg-neutral-50 disabled:text-neutral-300 disabled:hover:bg-transparent"
              >
                关闭所有标签
              </button>
            </>
          )}
        </Popover>
      </div>
    </div>
  );
}

/** 章节正文：单列排版，右栏对话留给提问 */
function ChapterView({ chapter, figureMap }: { chapter?: WorkbenchChapter; figureMap: FigureMap }) {
  if (!chapter) return null;
  return (
    <div className="h-full overflow-y-auto">
      <article className="mx-auto max-w-[860px] px-8 pb-16 pt-7">
        <h1 className="text-[21px] font-semibold tracking-[-0.015em] text-[#171717]">{chapter.title}</h1>
        <div className="mt-1">
          <MarkdownView content={chapter.content} figureMap={figureMap} />
        </div>
      </article>
    </div>
  );
}

/** 课件：PDF 走浏览器原生预览；PPTX 浏览器渲染不了，给下载出口 */
function FileView({ file }: { file?: WorkbenchFile }) {
  if (!file) return null;
  if (file.ext === "pdf") {
    return <iframe key={file.id} src={`/api/learn/files/${file.id}`} title={file.name} className="h-full w-full border-0" />;
  }
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3">
      <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-neutral-100 text-neutral-400">
        <Presentation className="h-5 w-5" />
      </span>
      <p className="max-w-[420px] truncate text-[13px] text-neutral-600">{file.name}</p>
      <a
        href={`/api/learn/files/${file.id}`}
        download={file.name}
        className="inline-flex items-center gap-1.5 rounded-lg bg-neutral-900 px-3 py-1.5 text-[12px] text-white transition-colors duration-300 hover:bg-neutral-700"
      >
        <Download className="h-3.5 w-3.5" />
        下载打开
      </a>
    </div>
  );
}

/** 题集占位：练习 / 错题 / 收藏的结构先立住，具体玩法待定稿 */
function QuizPlaceholder({ sub }: { sub: QuizSub }) {
  const row = QUIZ_ROWS.find((r) => r.sub === sub) ?? QUIZ_ROWS[0];
  const Icon = row.icon;
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3">
      <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-neutral-100 text-neutral-400">
        <Icon className={cn("h-5 w-5", sub === "wrong" && "text-red-300")} />
      </span>
      <p className="text-[12px] text-neutral-400">{row.label} · 题集定稿后接入</p>
    </div>
  );
}

/** 左栏展开态：课程头 + 章节 / 题集 / 课件 三组（上传收在课件组头，选中行用描边卡片） */
function RailLeft({
  course,
  chapters,
  courseware,
  active,
  uploading,
  onCollapse,
  onOpenChapter,
  onOpenQuiz,
  onOpenFile,
  onUploadPick,
  uploadInputRef,
}: {
  course: { id: number; name: string };
  chapters: WorkbenchChapter[];
  courseware: WorkbenchFile[];
  active: LearnTab | null;
  uploading: boolean;
  onCollapse: () => void;
  onOpenChapter: (c: WorkbenchChapter) => void;
  onOpenQuiz: (sub: QuizSub) => void;
  onOpenFile: (f: WorkbenchFile) => void;
  onUploadPick: (list: FileList | null) => void;
  uploadInputRef: React.RefObject<HTMLInputElement | null>;
}) {
  const rowBase =
    "group flex w-full items-center gap-2 rounded-lg px-2 py-[6px] text-left transition-colors duration-150";
  const onRow =
    "bg-white font-medium text-[#171717] ring-1 ring-neutral-150 shadow-[0_1px_2px_#00000008]";
  const offRow = "text-neutral-600 hover:bg-neutral-50 hover:text-neutral-900";
  const headLabel = "text-[12px] font-semibold tracking-[-0.01em] text-[#404040]";
  const headCount = "ml-1.5 text-[10px] font-normal tabular-nums text-neutral-300";

  return (
    <aside className="flex h-full w-full flex-col pr-1">
      {/* 课程头：标题按主字排（两行截断），不做导航条目相 */}
      <header className="shrink-0 border-b border-neutral-100 px-3.5 pb-3 pt-3.5">
        <div className="flex items-start justify-between gap-1.5">
          <h2 className="line-clamp-2 text-[15px] font-semibold leading-[22px] tracking-[-0.01em] text-[#171717]">
            {course.name}
          </h2>
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  aria-label="收起"
                  onClick={onCollapse}
                  className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-neutral-300 transition-colors duration-300 hover:bg-neutral-100 hover:text-neutral-700"
                />
              }
            >
              <PanelLeftClose className="h-4 w-4" />
            </TooltipTrigger>
            <TooltipContent>收起侧栏</TooltipContent>
          </Tooltip>
        </div>
      </header>

      <div className="scrollbar-hide min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {/* 章节：编号就在标题里，行只留文字 */}
        <section className="pt-2">
          <div className="flex items-center justify-between px-2">
            <p className={headLabel}>
              章节<span className={headCount}>{chapters.length}</span>
            </p>
          </div>
          <div className="mt-1 space-y-px">
            {chapters.map((c) => {
              const on = active?.kind === "chapter" && active.refId === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onOpenChapter(c)}
                  className={cn(rowBase, on ? onRow : offRow)}
                >
                  <span className="min-w-0 flex-1 truncate text-[12.5px] leading-5">{c.title}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* 题集：三个并排入口，不占一整列 */}
        <section className="mt-4 border-t border-neutral-100 pt-3">
          <div className="flex items-center justify-between px-2">
            <p className={headLabel}>题集</p>
          </div>
          <div className="mt-1.5 grid grid-cols-3 gap-1">
            {QUIZ_ROWS.map(({ sub, label, icon }) => {
              const on = active?.kind === "quiz" && active.refId === sub;
              const Icon = icon;
              return (
                <button
                  key={sub}
                  type="button"
                  onClick={() => onOpenQuiz(sub)}
                  className={cn(
                    "flex items-center justify-center gap-1 rounded-lg px-1 py-2 text-[11.5px] transition-colors duration-150",
                    on ? onRow : "bg-neutral-50 text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900",
                  )}
                >
                  <Icon
                    className={cn(
                      "h-3.5 w-3.5 shrink-0",
                      sub === "wrong" ? "text-red-400" : on ? "text-neutral-600" : "text-neutral-400",
                    )}
                  />
                  <span className="truncate">{label}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* 课件：上传收在组头的加号里 */}
        <section className="mt-4 border-t border-neutral-100 pt-3">
          <div className="flex items-center justify-between px-2">
            <p className={headLabel}>
              课件<span className={headCount}>{courseware.length}</span>
            </p>
            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    aria-label="上传课件"
                    onClick={() => uploadInputRef.current?.click()}
                    className={cn(
                      "flex h-5 w-5 items-center justify-center rounded text-neutral-400 transition-colors duration-150 hover:bg-neutral-100 hover:text-neutral-700",
                      uploading && "pointer-events-none",
                    )}
                  />
                }
              >
                {uploading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
              </TooltipTrigger>
              <TooltipContent>上传课件（PDF / PPTX）</TooltipContent>
            </Tooltip>
          </div>
          <div className="mt-1 space-y-px">
            {courseware.map((f) => {
              const on = active?.kind === "file" && active.refId === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => onOpenFile(f)}
                  className={cn(rowBase, on ? onRow : offRow)}
                >
                  <span className={cn("shrink-0", on ? "text-neutral-500" : "text-neutral-400")}>
                    {f.ext === "pptx" ? (
                      <Presentation className="h-3.5 w-3.5" />
                    ) : (
                      <FileText className="h-3.5 w-3.5" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[12px] leading-5">{f.name}</span>
                </button>
              );
            })}
          </div>
          <input
            ref={uploadInputRef}
            type="file"
            accept=".pdf,.pptx"
            multiple
            className="hidden"
            onChange={(e) => onUploadPick(e.target.files)}
          />
        </section>
      </div>
    </aside>
  );
}

/** 左栏收起态：48px 窄条，三组图标点开即展开 */
function RailCollapsed({ hasChapters, onExpand }: { hasChapters: boolean; onExpand: () => void }) {
  const icons = [
    { icon: <ListTree className="h-4 w-4" />, title: "章节" },
    { icon: <NotebookPen className="h-4 w-4" />, title: "题集" },
    { icon: <FolderOpen className="h-4 w-4" />, title: "课件" },
  ];
  return (
    <div className="flex h-full w-full flex-col items-center gap-2 py-2">
      <button
        onClick={onExpand}
        title="展开"
        aria-label="展开侧栏"
        className="group flex size-9 items-center justify-center rounded-xl bg-white text-neutral-400 shadow-[0_0_1px_0_rgba(0,0,0,0.2),0_2px_8px_0_rgba(0,0,0,0.06)] transition-colors hover:text-neutral-600"
      >
        <PanelLeftOpen size={16} />
      </button>
      {icons.map(({ icon, title }) => (
        <button
          key={title}
          type="button"
          title={title}
          aria-label={title}
          onClick={onExpand}
          className={cn(
            "flex size-9 items-center justify-center rounded-xl transition-colors",
            hasChapters
              ? "text-neutral-400 hover:bg-white/70 hover:text-neutral-700"
              : "text-neutral-300",
          )}
        >
          {icon}
        </button>
      ))}
      <span
        className="flex flex-1 items-center gap-2 text-[11px] text-neutral-400"
        style={{ writingMode: "vertical-rl", letterSpacing: 4 }}
      >
        课程工作台
      </span>
    </div>
  );
}
