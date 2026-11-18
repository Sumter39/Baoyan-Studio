"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { type FigureMap } from "@/features/courses/md-view";
import { ChatPane, type ChatMsg } from "@/features/courses/chat/pane";
import { type CourseTab, type QuizSub, type WorkbenchChapter, type WorkbenchFile, QUIZ_TAB_TITLE, tabId } from "@/features/courses/workbench/tabs";
import { ChapterView, FileView, QuizPlaceholder, TabStrip } from "@/features/courses/workbench/panes";
import { RailCollapsed, RailLeft } from "@/features/courses/workbench/rails";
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
  const [tabs, setTabs] = useState<CourseTab[]>([]);
  const [activeId, setActiveId] = useState("");

  function commit(next: CourseTab[], nextActive: string) {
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
    let restored: { tabs: CourseTab[]; active: string } | null = null;
    try {
      const raw = localStorage.getItem(tabsKey);
      if (raw) {
        const saved = JSON.parse(raw) as { tabs?: CourseTab[]; active?: string | null };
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

  function openTab(t: CourseTab) {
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
