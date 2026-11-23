"use client";

import { useRouter } from "next/navigation";
import { Pencil, PanelRightOpen, Save } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { PaneSash } from "@/components/ui/pane-sash";
import { TooltipProvider } from "@/components/ui/tooltip";
import { usePaneLayout, SESSIONS_W } from "@/hooks/use-pane-layout";
import { chapterAnchor, chapterAnchorPrefix, flattenHeadings, parseDraft, parseHeadings, replaceChapterBlockAt, type DraftDoc } from "@/features/courses/md";
import { type FigureMap } from "@/features/courses/md-view";
import { ChatPane } from "@/features/courses/chat/pane";
import type { ComposerAttachment, ComposerImage, SessionChip } from "@/components/chat/composer";
import { previewForFile, type Preview } from "@/components/preview/file-preview";
import { useCourseChat, type CourseChatMsg, type CourseThread } from "@/features/courses/chat/use-course-chat";
import { useQuoteExcerpt } from "@/hooks/use-quote-excerpt";
import { CourseVersionGraph } from "@/features/courses/workbench/version-graph";
import { DocEditor, type DocEditorApi, type DocSaveResult } from "@/features/courses/workbench/editor";
import { type CourseTab, type QuizSub, type WorkbenchChapter, type WorkbenchFile, QUIZ_TAB_TITLE, tabId } from "@/features/courses/workbench/tabs";
import { DocView, FileView, QuizPlaceholder, TabStrip, type DocScrollTarget } from "@/features/courses/workbench/panes";
import { RailCollapsed, RailLeft, type NavState } from "@/features/courses/workbench/rails";

/** 文档内位置：章下标 + 小节下标 + 从当前锚点到下一锚点的比例（0–1） */
type DocSpot = { chapterIndex: number; headingIndex: number | null; fraction: number };

function headingIndexFromAnchor(anchor: string | null): number | null {
  const m = /-h(\d+)$/.exec(anchor ?? "");
  return m ? Number(m[1]) : null;
}

/** 源码行 → 草稿位置；行落在小节内部时带出比例 */
function spotFromLine(d: DraftDoc, line: number): DocSpot | null {
  if (!d.chapters.length) return null;
  let chapterIndex = 0;
  d.chapters.forEach((c, i) => {
    if (c.startLine <= line) chapterIndex = i;
  });
  const chapter = d.chapters[chapterIndex];
  const flat = flattenHeadings(chapter.headings);
  let headingIndex: number | null = null;
  for (const h of flat) {
    if (h.line <= line) headingIndex = h.index;
    else break;
  }
  const pos = headingIndex == null ? -1 : flat.findIndex((h) => h.index === headingIndex);
  const anchorLine = pos >= 0 ? flat[pos].line : chapter.startLine;
  const nextLine =
    (pos >= 0 ? flat[pos + 1]?.line : flat[0]?.line) ??
    d.chapters[chapterIndex + 1]?.startLine ??
    anchorLine + 1;
  const span = Math.max(1, nextLine - anchorLine);
  return {
    chapterIndex,
    headingIndex,
    fraction: Math.min(1, Math.max(0, (line - anchorLine) / span)),
  };
}

/** 草稿位置 → 源码行（用于切回源码时落到预览停住的地方） */
function lineAtSpot(d: DraftDoc, spot: DocSpot): number {
  const chapter = d.chapters[spot.chapterIndex];
  if (!chapter) return 1;
  const flat = flattenHeadings(chapter.headings);
  const pos = spot.headingIndex == null ? -1 : flat.findIndex((h) => h.index === spot.headingIndex);
  const anchorLine = pos >= 0 ? flat[pos].line : chapter.startLine;
  const nextLine =
    (pos >= 0 ? flat[pos + 1]?.line : flat[0]?.line) ??
    d.chapters[spot.chapterIndex + 1]?.startLine ??
    anchorLine + 1;
  const span = Math.max(0, nextLine - anchorLine);
  if (!span) return anchorLine;
  const fraction = Math.min(1, Math.max(0, spot.fraction));
  return Math.min(anchorLine + Math.round(fraction * span), nextLine - 1);
}

/** 草稿位置 → 预览落点（不含 nonce） */
function draftTargetAt(d: DraftDoc, spot: DocSpot): Omit<DocScrollTarget, "nonce"> | null {
  const chapter = d.chapters[spot.chapterIndex];
  if (!chapter) return null;
  const flat = flattenHeadings(chapter.headings);
  const pos = spot.headingIndex == null ? -1 : flat.findIndex((h) => h.index === spot.headingIndex);
  const headingIndex = pos >= 0 ? spot.headingIndex : null;
  const anchor = headingIndex == null ? chapterAnchorPrefix(chapter.id) : chapterAnchor(chapter.id, headingIndex);
  let nextAnchor: string | null = null;
  if (headingIndex == null) nextAnchor = flat[0] ? chapterAnchor(chapter.id, flat[0].index) : null;
  else if (flat[pos + 1]) nextAnchor = chapterAnchor(chapter.id, flat[pos + 1].index);
  if (!nextAnchor) {
    const nextChapter = d.chapters[spot.chapterIndex + 1];
    if (nextChapter) nextAnchor = chapterAnchorPrefix(nextChapter.id);
  }
  return { anchor, nextAnchor, fraction: spot.fraction, instant: true };
}

/** 草稿位置 → 已保存正文落点（章节按位置对应，标题序号仍存在才用小节锚点） */
function savedAnchorAt(list: WorkbenchChapter[], spot: DocSpot) {
  if (!list.length) return null;
  const chapterIndex = Math.min(Math.max(0, spot.chapterIndex), list.length - 1);
  const chapter = list[chapterIndex];
  const flat = flattenHeadings(parseHeadings(chapter.content));
  const pos = spot.headingIndex == null ? -1 : flat.findIndex((h) => h.index === spot.headingIndex);
  const headingIndex = pos >= 0 ? spot.headingIndex : null;
  const anchor = headingIndex == null ? chapterAnchorPrefix(chapter.id) : chapterAnchor(chapter.id, headingIndex);
  let nextAnchor: string | null = null;
  if (headingIndex == null) nextAnchor = flat[0] ? chapterAnchor(chapter.id, flat[0].index) : null;
  else if (flat[pos + 1]) nextAnchor = chapterAnchor(chapter.id, flat[pos + 1].index);
  if (!nextAnchor && list[chapterIndex + 1]) nextAnchor = chapterAnchorPrefix(list[chapterIndex + 1].id);
  return {
    chapterId: chapter.id,
    headingAnchor: headingIndex == null ? null : anchor,
    target: { anchor, nextAnchor, fraction: spot.fraction, instant: true } as Omit<DocScrollTarget, "nonce">,
  };
}

/**
 * 课程工作台：左栏三组（章节 / 题集 / 课件）+ 中区浏览器式标签页（跨会话记忆，右键可关闭左侧/右侧/其他/所有）+
 * 右栏章节辅助对话常驻（上下文=最后读到的章，课件/题集标签下不消失；面板默认展开，面板内可收起成窄条、窄条可再展开，镜像左栏）。
 */
export function Workbench({
  course,
  md,
  intro,
  chapters,
  files,
  chatByThread,
  threads: initialThreads,
  latestThreadByChapter,
  versionCount,
}: {
  course: { id: number; name: string };
  /** 课程正文全文（编辑器的单一事实源） */
  md: string;
  /** 课程导语：第一个 ## 之前的原文 */
  intro: string;
  chapters: WorkbenchChapter[];
  files: WorkbenchFile[];
  /** 按线程分组的对话消息（每章默认活跃线程已含） */
  chatByThread: Record<string, CourseChatMsg[]>;
  /** 历史对话线程（按最近活跃倒序） */
  threads: CourseThread[];
  /** 各章默认活跃线程（最新有消息的线程，没有消息则最新线程） */
  latestThreadByChapter: Record<string, number>;
  /** 版本图谱入口角标：课程版本数（一门课一条链） */
  versionCount: number;
}) {
  const router = useRouter();

  // 课程正文的本地快照：保存后由保存结果直接更新，不等 router.refresh 的往返
  const [snapshot, setSnapshot] = useState(() => ({ name: course.name, md, chapters, intro }));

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

  // 左栏折叠记忆：同样在变更动作里同步写 ls
  const navKey = `learn-nav-${course.id}`;
  const [nav, setNav] = useState<NavState>({ chaptersOpen: true, coursewareOpen: true, threadsOpen: true, expanded: [] });
  function commitNav(next: NavState) {
    setNav(next);
    try {
      localStorage.setItem(navKey, JSON.stringify(next));
    } catch {
      // 忽略写入失败
    }
  }

  const [scrollTarget, setScrollTarget] = useState<DocScrollTarget | null>(null);
  const scrollNonce = useRef(0);
  /** 运行/观战中的章（busy 时滚动探查不得把对话上下文从它上面撬走） */
  const busyChapterRef = useRef<number | null>(null);
  const [activeChapterId, setActiveChapterId] = useState<number | null>(snapshot.chapters[0]?.id ?? null);
  /** 当前可见小节的锚点（滚动同步；无小节时为 null） */
  const [activeHeading, setActiveHeading] = useState<string | null>(null);
  /** 小节内进度只进 ref：随滚动每帧变化，放 state 会把整棵工作台重渲 */
  const activeFractionRef = useRef(0);
  const draftFractionRef = useRef(0);

  /** 正文状态：阅读 / 源码 / 草稿预览；对话上下文始终绑上次保存的章节 */
  const [docMode, setDocMode] = useState<"read" | "edit" | "preview">("read");
  const [dirty, setDirty] = useState(false);
  const [draft, setDraft] = useState<DraftDoc>(() => parseDraft(md));
  /** 编辑/预览态左栏高亮（草稿章节 id） */
  const [draftHighlight, setDraftHighlight] = useState<{ chapterId: number | null; anchor: string | null }>({
    chapterId: null,
    anchor: null,
  });
  const [editorJump, setEditorJump] = useState<{ line: number; nonce: number; smooth?: boolean } | null>(null);
  const editorJumpNonce = useRef(0);
  const editorApiRef = useRef<DocEditorApi | null>(null);
  const [closeConfirm, setCloseConfirm] = useState<{ next: CourseTab[]; nextActive: string } | null>(null);
  const [doneConfirm, setDoneConfirm] = useState(false);
  /** 历史对话删除确认（级联删该线程全部消息） */
  const [deleteThreadConfirm, setDeleteThreadConfirm] = useState<CourseThread | null>(null);
  /** 版本图谱弹窗（按章） */
  const [graphOpen, setGraphOpen] = useState(false);
  /** rail 的版本计数：对话轮收尾即时拉版本链元数据；保存/恢复走 router.refresh 后采纳服务端 prop */
  const [liveVersionCount, setLiveVersionCount] = useState(versionCount);
  useEffect(() => {
    setLiveVersionCount(versionCount);
  }, [versionCount]);

  const syncVersionCount = useCallback(async () => {
    try {
      const res = await fetch(`/api/learn/versions?courseId=${course.id}`);
      if (!res.ok) return;
      const j = (await res.json()) as { ok?: boolean; versions?: unknown[] };
      if (j.ok && Array.isArray(j.versions)) setLiveVersionCount(j.versions.length);
    } catch {
      // 忽略：下一轮收尾再同步
    }
  }, [course.id]);

  const draftLineByAnchor = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of draft.chapters) {
      map.set(chapterAnchorPrefix(c.id), c.startLine);
      for (const h of flattenHeadings(c.headings)) {
        map.set(chapterAnchor(c.id, h.index), h.line);
      }
    }
    return map;
  }, [draft]);
  const handleVisibleChapter = useCallback((id: number, heading: string | null, fraction: number) => {
    activeFractionRef.current = fraction;
    setActiveChapterId((prev) => {
      // 运行/观战期间 AI 正在直播写当前章：直播增量把文档撑高，底部夹紧的滚动位置不再贴底，
      // 探查会瞬时误判回上一章——busy 时锁住运行章这个上下文，结束后下一次滚动自然校准
      const busy = busyChapterRef.current;
      if (busy != null && prev === busy && id !== busy) return prev;
      return prev === id ? prev : id;
    });
    setActiveHeading((prev) => (prev === heading ? prev : heading));
  }, []);
  const [wide, setWide] = useState(true);
  const [uploading, setUploading] = useState(false);
  // 三栏拖拽契约（AI 文书同款 usePaneLayout）：左栏/右栏按比例持久化 + 拖拽 <120 吸附收起 / >150 吸附展开；
  // 默认比例按 1280px 基准标定（左栏 256、右栏对话 400），与现行固定宽等值
  const { sessionsPx, sessionsCollapsed, setSessionsCollapsed, chatWidth, chatCollapsed, setChatCollapsed, resizing, snapAnim, dragRef, workbenchRef, sessionsBoxRef, chatBoxRef, startDrag } = usePaneLayout(
    "courses-workbench-layout",
    400 / 1024,
    0,
    { rightDrag: true, defaultSessionsRatio: 256 / 1280 },
  );
  /** 章节对话（writer 同机制）：思考流 / ask_user / 编辑态门禁 / write_chapter 直改本章 / 停止 / 编辑重发 */
  const initialByThread = useMemo(
    () => Object.fromEntries(Object.entries(chatByThread).map(([k, v]) => [Number(k), v as CourseChatMsg[]])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const initialActive = useMemo(
    () => Object.fromEntries(Object.entries(latestThreadByChapter).map(([k, v]) => [Number(k), v])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  /** AI 正在写的章节（artifact 增量）：阅读态预览跟随逐字写入，收尾终值合并进本地快照 */
  const [liveChapter, setLiveChapter] = useState<{ chapterId: number; content: string } | null>(null);
  const handleChapterLive = useCallback((chapterId: number, content: string) => {
    setLiveChapter((cur) => (cur && cur.chapterId === chapterId ? { chapterId, content } : { chapterId, content }));
  }, []);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const on = () => setWide(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  useEffect(() => {
    let restored: { tabs: CourseTab[]; active: string } | null = null;
    try {
      const raw = localStorage.getItem(tabsKey);
      if (raw) {
        const saved = JSON.parse(raw) as { tabs?: CourseTab[]; active?: string | null };
        // 旧版一章一标签的记忆不再恢复；正文统一由一个 doc 标签承载
        const others: CourseTab[] = [];
        for (const t of saved.tabs ?? []) {
          if (t.kind === "file" && files.some((f) => f.id === t.refId)) others.push(t);
          else if (t.kind === "quiz") others.push(t);
        }
        const nextTabs: CourseTab[] = [
          ...(chapters.length ? [{ id: tabId.doc, kind: "doc" as const, title: course.name }] : []),
          ...others,
        ];
        if (nextTabs.length) {
          restored = {
            tabs: nextTabs,
            active: nextTabs.some((t) => t.id === saved.active) ? saved.active! : nextTabs[0].id,
          };
        }
      }
    } catch {
      // 坏数据当没有记忆处理
    }
    if (!restored) {
      restored = chapters.length
        ? { tabs: [{ id: tabId.doc, kind: "doc", title: course.name }], active: tabId.doc }
        : { tabs: [], active: "" };
    }

    let restoredNav: NavState = { chaptersOpen: true, coursewareOpen: true, threadsOpen: true, expanded: [] };
    try {
      const raw = localStorage.getItem(navKey);
      if (raw) {
        const saved = JSON.parse(raw) as Partial<NavState>;
        restoredNav = {
          chaptersOpen: saved.chaptersOpen !== false,
          coursewareOpen: saved.coursewareOpen !== false,
          threadsOpen: saved.threadsOpen !== false,
          expanded: Array.isArray(saved.expanded)
            ? saved.expanded.filter((id): id is number => chapters.some((c) => c.id === id))
            : [],
        };
      }
    } catch {
      // 坏数据当没有记忆处理
    }

    // 挂载期一次性恢复 ls 记忆（外部系统初值回填，规则对这种场景误报）
    if (restored) {
      const activeTab = restored.tabs.find((t) => t.id === restored!.active);
      if (activeTab?.kind === "file") restoredNav = { ...restoredNav, coursewareOpen: true };
      // eslint-disable-next-line react-hooks/set-state-in-effect
      commit(restored.tabs, restored.active);
    }
    commitNav(restoredNav);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const chapterById = useMemo(() => new Map(snapshot.chapters.map((c) => [c.id, c])), [snapshot.chapters]);
  const fileById = useMemo(() => new Map(files.map((f) => [f.id, f])), [files]);
  const figureMap = useMemo<FigureMap>(() => {
    const map: FigureMap = {};
    for (const f of files) if (f.kind === "figure") map[f.name.toLowerCase()] = f.id;
    return map;
  }, [files]);
  const courseware = useMemo(() => files.filter((f) => f.kind === "courseware"), [files]);

  const active = tabs.find((t) => t.id === activeId) ?? null;
  const docActive = active?.kind === "doc";
  /** 对话上下文章：滚动探查只在正文标签下跑，其余标签下停在最后读到的章 */
  const chatChapter = activeChapterId != null ? chapterById.get(activeChapterId) : undefined;

  function openTab(t: CourseTab) {
    commit(tabs.some((x) => x.id === t.id) ? tabs : [...tabs, t], t.id);
  }
  const docTab = { id: tabId.doc, kind: "doc" as const, title: snapshot.name };
  /** 左栏索引：始终复用同一个正文标签，只在文档内定位 */
  function revealInDoc(anchor: string, chapterId: number, heading: string | null) {
    setActiveChapterId(chapterId);
    setActiveHeading(heading);
    // 索引跳转的目标就是锚点顶部；立刻清掉上一处的进度，平滑滚动途中点“编辑”不会带着旧比例
    activeFractionRef.current = 0;
    setScrollTarget({ anchor, nonce: ++scrollNonce.current });
    if (snapshot.chapters.length) openTab(docTab);
  }

  const applyEditorLine = useCallback((line: number, d: DraftDoc) => {
    let chapterId: number | null = null;
    let anchor: string | null = null;
    for (const c of d.chapters) {
      if (c.startLine <= line) chapterId = c.id;
      else break;
    }
    if (chapterId != null) {
      const chapter = d.chapters.find((c) => c.id === chapterId);
      if (chapter) {
        for (const h of flattenHeadings(chapter.headings)) {
          if (h.line <= line) anchor = chapterAnchor(chapterId, h.index);
          else break;
        }
      }
    }
    setDraftHighlight((prev) =>
      prev.chapterId === chapterId && prev.anchor === anchor ? prev : { chapterId, anchor },
    );
  }, []);

  const handleOutline = useCallback(
    (next: DraftDoc) => {
      setDraft(next);
      // 新增 / 删除标题后锚点序号会变：按编辑器当前可见行重新对齐左栏高亮
      if (docMode === "edit") {
        const line = editorApiRef.current?.getVisibleLine();
        if (line != null) applyEditorLine(line, next);
      }
    },
    [docMode, applyEditorLine],
  );

  function handleCursorLine(line: number) {
    applyEditorLine(line, draft);
  }

  const handleDraftVisible = useCallback((chapterId: number, heading: string | null, fraction: number) => {
    draftFractionRef.current = fraction;
    setDraftHighlight((prev) =>
      prev.chapterId === chapterId && prev.anchor === heading ? prev : { chapterId, anchor: heading },
    );
  }, []);

  function handleSaved(result: DocSaveResult) {
    const nextIntro = parseDraft(result.md).intro;
    setSnapshot({ name: result.name, md: result.md, chapters: result.chapters, intro: nextIntro });
    setDirty(false);
    const nextActive = result.chapters[result.cursorDraftIndex]?.id ?? result.chapters[0]?.id ?? null;
    setActiveChapterId(nextActive);
    setActiveHeading(null);
    commit(
      tabs.map((t) => (t.kind === "doc" ? { ...t, title: result.name } : t)),
      activeId,
    );
    router.refresh();
  }

  /** 草稿章节 id 不同，按位置把编辑态的展开状态换回真实章节 id，避免把负数写进导航记忆 */
  function restoreNavExpanded(chaptersOverride?: WorkbenchChapter[]) {
    const saved = chaptersOverride ?? snapshot.chapters;
    const savedIds = nav.expanded
      .map((id) => draft.chapters.findIndex((c) => c.id === id))
      .filter((i) => i >= 0)
      .map((i) => saved[i]?.id)
      .filter((id): id is number => id != null);
    commitNav({ ...nav, expanded: savedIds });
  }

  function enterEdit() {
    if (docMode !== "read" || !snapshot.chapters.length) return;
    const next = parseDraft(snapshot.md);
    const savedIndex = Math.max(
      0,
      snapshot.chapters.findIndex((c) => c.id === activeChapterId),
    );
    const saved = snapshot.chapters[savedIndex];
    const draftChapter = next.chapters[savedIndex];
    const draftHeadings = draftChapter ? flattenHeadings(draftChapter.headings) : [];
    // 从阅读区当前小节进入：带着小节内的阅读进度，而不是只跳章首
    const headingIndex =
      saved && activeHeading?.startsWith(`${chapterAnchorPrefix(saved.id)}-h`)
        ? headingIndexFromAnchor(activeHeading)
        : null;
    const spot: DocSpot = {
      chapterIndex: savedIndex,
      headingIndex:
        headingIndex != null && draftHeadings.some((h) => h.index === headingIndex) ? headingIndex : null,
      fraction: activeFractionRef.current,
    };
    const expanded = nav.expanded
      .map((id) => snapshot.chapters.findIndex((c) => c.id === id))
      .filter((i) => i >= 0 && i < next.chapters.length)
      .map((i) => next.chapters[i].id);
    setDraft(next);
    setDirty(false);
    setScrollTarget(null);
    setDocMode("edit");
    setEditorJump({ line: lineAtSpot(next, spot), nonce: ++editorJumpNonce.current });
    setDraftHighlight({
      chapterId: draftChapter?.id ?? null,
      anchor:
        draftChapter && spot.headingIndex != null
          ? chapterAnchor(draftChapter.id, spot.headingIndex)
          : null,
    });
    draftFractionRef.current = spot.fraction;
    commitNav({ ...nav, expanded });
    openTab(docTab);
  }

  function changeDocMode(next: "edit" | "preview") {
    if (next === "preview") {
      // 源码 → 预览：按编辑器视口顶部那一行换算草稿锚点，预览直接落位
      const mdNow = editorApiRef.current?.getValue() ?? snapshot.md;
      const line = editorApiRef.current?.getVisibleLine() ?? 1;
      const parsed = parseDraft(mdNow);
      const spot = spotFromLine(parsed, line);
      if (spot) {
        const chapter = parsed.chapters[spot.chapterIndex];
        setDraftHighlight({
          chapterId: chapter?.id ?? null,
          anchor:
            chapter && spot.headingIndex != null
              ? chapterAnchor(chapter.id, spot.headingIndex)
              : null,
        });
        draftFractionRef.current = spot.fraction;
        const target = draftTargetAt(parsed, spot);
        setScrollTarget(target ? { ...target, nonce: ++scrollNonce.current } : null);
      } else {
        setScrollTarget(null);
      }
      setDocMode("preview");
      return;
    }
    // 预览 → 源码：按预览当前锚点和进度换算源码行（草稿取编辑器最新内容，避免 150ms 大纲防抖的滞后）
    const mdNow = editorApiRef.current?.getValue();
    const parsed = mdNow ? parseDraft(mdNow) : draft;
    if (parsed.chapters.length) {
      const chapterIndex = Math.max(
        0,
        parsed.chapters.findIndex((c) => c.id === draftHighlight.chapterId),
      );
      const spot: DocSpot = {
        chapterIndex,
        headingIndex: headingIndexFromAnchor(draftHighlight.anchor),
        fraction: draftFractionRef.current,
      };
      setEditorJump({ line: lineAtSpot(parsed, spot), nonce: ++editorJumpNonce.current });
    }
    setDocMode("edit");
  }

  function exitEdit(overrideChapters?: WorkbenchChapter[]) {
    const list = overrideChapters ?? snapshot.chapters;
    let spot: DocSpot | null = null;
    if (docMode === "edit") {
      const mdNow = editorApiRef.current?.getValue();
      const line = editorApiRef.current?.getVisibleLine() ?? 1;
      spot = spotFromLine(mdNow ? parseDraft(mdNow) : draft, line);
    } else if (docMode === "preview") {
      const chapterIndex = draft.chapters.findIndex((c) => c.id === draftHighlight.chapterId);
      if (chapterIndex >= 0) {
        spot = {
          chapterIndex,
          headingIndex: headingIndexFromAnchor(draftHighlight.anchor),
          fraction: draftFractionRef.current,
        };
      }
    }
    if (spot) draftFractionRef.current = spot.fraction;
    const landed = spot ? savedAnchorAt(list, spot) : null;
    setDocMode("read");
    setDirty(false);
    setEditorJump(null);
    setDoneConfirm(false);
    restoreNavExpanded(overrideChapters);
    if (landed) {
      setActiveChapterId(landed.chapterId);
      setActiveHeading(landed.headingAnchor);
      activeFractionRef.current = spot?.fraction ?? 0;
      setScrollTarget({ ...landed.target, nonce: ++scrollNonce.current });
    } else {
      setScrollTarget(null);
    }
  }

  const openChapter = (c: WorkbenchChapter) => {
    if (docMode === "edit") {
      openTab(docTab);
      draftFractionRef.current = 0;
      setDraftHighlight({ chapterId: c.id, anchor: null });
      setEditorJump({
        line: draftLineByAnchor.get(chapterAnchorPrefix(c.id)) ?? 1,
        nonce: ++editorJumpNonce.current,
        smooth: true,
      });
      return;
    }
    if (docMode === "preview") {
      openTab(docTab);
      draftFractionRef.current = 0;
      setDraftHighlight({ chapterId: c.id, anchor: null });
      setScrollTarget({ anchor: chapterAnchorPrefix(c.id), nonce: ++scrollNonce.current });
      return;
    }
    revealInDoc(chapterAnchorPrefix(c.id), c.id, null);
  };
  const openChapterSection = (c: WorkbenchChapter, anchor: string) => {
    if (docMode === "edit") {
      openTab(docTab);
      draftFractionRef.current = 0;
      setDraftHighlight({ chapterId: c.id, anchor });
      setEditorJump({
        line: draftLineByAnchor.get(anchor) ?? draftLineByAnchor.get(chapterAnchorPrefix(c.id)) ?? 1,
        nonce: ++editorJumpNonce.current,
        smooth: true,
      });
      return;
    }
    if (docMode === "preview") {
      openTab(docTab);
      draftFractionRef.current = 0;
      setDraftHighlight({ chapterId: c.id, anchor });
      setScrollTarget({ anchor, nonce: ++scrollNonce.current });
      return;
    }
    revealInDoc(anchor, c.id, anchor);
  };
  const openFile = (f: WorkbenchFile) => {
    commitNav({ ...nav, coursewareOpen: true });
    openTab({ id: tabId.file(f.id), kind: "file", refId: f.id, title: f.name, ext: f.ext });
  };
  function selectTab(id: string) {
    const t = tabs.find((x) => x.id === id);
    if (t?.kind === "file") commitNav({ ...nav, coursewareOpen: true });
    commit(tabs, id);
  }
  const openQuiz = (sub: QuizSub) =>
    openTab({ id: tabId.quiz(sub), kind: "quiz", refId: sub, title: QUIZ_TAB_TITLE[sub] });

  /** 所有关闭路径共用：会关掉有未保存修改的正文标签时先确认 */
  function guardedCommit(next: CourseTab[], nextActive: string) {
    const hadDoc = tabs.some((t) => t.kind === "doc");
    const keepDoc = next.some((t) => t.kind === "doc");
    if (hadDoc && !keepDoc) {
      if (dirty) {
        setCloseConfirm({ next, nextActive });
        return;
      }
      setDocMode("read");
      setDirty(false);
      setEditorJump(null);
      setScrollTarget(null);
      restoreNavExpanded();
    }
    commit(next, nextActive);
  }

  function closeTab(id: string) {
    const idx = tabs.findIndex((t) => t.id === id);
    const next = tabs.filter((t) => t.id !== id);
    const nextActive =
      id === activeId ? (next[Math.min(idx, next.length - 1)]?.id ?? "") : activeId;
    guardedCommit(next, nextActive);
  }
  /** 成批关闭都以被点的标签为界；激活标签若被关掉，激活落到界标上 */
  const closeOthers = (id: string) => {
    if (!tabs.some((t) => t.id === id)) return;
    guardedCommit(tabs.filter((t) => t.id === id), id);
  };
  const closeLeft = (id: string) => {
    const idx = tabs.findIndex((t) => t.id === id);
    if (idx <= 0) return;
    guardedCommit(tabs.slice(idx), tabs.findIndex((t) => t.id === activeId) < idx ? id : activeId);
  };
  const closeRight = (id: string) => {
    const idx = tabs.findIndex((t) => t.id === id);
    if (idx >= tabs.length - 1) return;
    guardedCommit(tabs.slice(0, idx + 1), tabs.findIndex((t) => t.id === activeId) > idx ? id : activeId);
  };
  const closeAll = () => guardedCommit([], "");

  const uploadInputRef = useRef<HTMLInputElement>(null);
  async function uploadCourseware(files: File[]) {
    if (!files.length) return;
    const fd = new FormData();
    for (const f of files) fd.append("files", f);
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
        commitNav({ ...nav, coursewareOpen: true });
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

  async function sendChat(text: string, quote: string | null, attachments: ComposerAttachment[], images?: ComposerImage[]) {
    if (!chatChapter || chat.busy) return;
    void chat.send(chatChapter.id, text, { editing: docMode !== "read", quote, attachments, images });
  }

  /** AI 写章节的终值合并进本地快照：块级手术与服务端同规则（md 是唯一事实源），不等整页刷新 */
  const handleChapterContent = useCallback(
    (chapterId: number, content: string) => {
      setLiveChapter(null);
      setSnapshot((snap) => {
        const idx = snap.chapters.findIndex((c) => c.id === chapterId);
        if (idx < 0) return snap;
        const md = replaceChapterBlockAt(snap.md, idx, content);
        const chapters = snap.chapters.map((c) => (c.id === chapterId ? { ...c, content } : c));
        return { ...snap, md, chapters };
      });
      // AI 改写轮已入版本链，rail 的（N）不等整页刷新
      void syncVersionCount();
    },
    [syncVersionCount],
  );

  /** 整篇恢复后的快照刷新：md + 服务端重建的章节行（按标题对齐尽量保 id），不等整页刷新 */
  const handleRestoredMd = useCallback(
    (md: string, chapters: WorkbenchChapter[]) => {
      const intro = parseDraft(md).intro;
      setSnapshot((snap) => ({ ...snap, md, chapters, intro }));
      setActiveChapterId((cur) => (chapters.some((c) => c.id === cur) ? cur : chapters[0]?.id ?? null));
      setActiveHeading(null);
      router.refresh();
    },
    [],
  );

  /** 编辑态门禁确认前置：有草稿先保存（失败则不续跑），再退出编辑模式 */
  async function exitEditModeForGate(): Promise<boolean> {
    if (docMode === "read") return true;
    try {
      if (dirty) {
        const result = await editorApiRef.current?.save();
        if (!result) return false;
      }
      exitEdit();
      return true;
    } catch {
      return false;
    }
  }

  const chat = useCourseChat({
    courseId: course.id,
    initialByThread: initialByThread,
    initialThreads: initialThreads,
    initialActiveByChapter: initialActive,
    viewChapterId: chatChapter?.id ?? null,
    onChapterLive: handleChapterLive,
    onChapterFinal: handleChapterContent,
    exitEditMode: exitEditModeForGate,
  });

  // 划选摘录引用（writer 同款）：阅读区/源码区/对话区标了 data-quote-source 的区域内选中文字 → 浮条「添加到对话」
  const { selections, removeSelection, clearSelections, quotePickBar } = useQuoteExcerpt();

  // busy 章 = 观战章优先，其次本窗口运行的章（滚动探查锁上下文用）
  useEffect(() => {
    busyChapterRef.current = chat.busy ? (chat.spectateId ?? chat.runChapterRef.current) : null;
  });

  // 换章/挂载恢复挂起快照（ask_user 待答 / 编辑态门禁）；流式中不恢复
  const chatChapterId = chatChapter?.id ?? null;
  useEffect(() => {
    if (chatChapterId != null && !chat.streaming) chat.restoreParked(chatChapterId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatChapterId]);

  /** AI 写入期间禁止进入编辑模式（直播写入在阅读态预览进行；编辑态发送会先挂起等确认） */
  const displayChapters = liveChapter
    ? snapshot.chapters.map((c) => (c.id === liveChapter.chapterId ? { ...c, content: liveChapter.content } : c))
    : snapshot.chapters;

  const editingDoc = docMode !== "read";
  const railChapters = editingDoc ? draft.chapters : snapshot.chapters;
  const railCourse = { ...course, name: editingDoc ? draft.title ?? snapshot.name : snapshot.name };
  const railActiveId = editingDoc ? draftHighlight.chapterId : activeChapterId;
  const railActiveAnchor = editingDoc ? draftHighlight.anchor : docActive ? activeHeading : null;
  /** 课程正文未保存卡：退出编辑与关闭标签共用同一套文案与图标，只换主按钮动词 */
  const unsavedDocDialog = {
    tone: "neutral" as const,
    icon: <Pencil size={16} />,
    confirmIcon: <Save size={13} />,
    title: "未保存的修改",
    description: "正文有尚未保存的修改，不保存将丢弃这些改动。",
    secondaryText: "不保存",
    secondaryTone: "danger" as const,
  };

  return (
    <TooltipProvider>
      <div ref={workbenchRef} className="flex h-full overflow-hidden">
        {/* 左栏：章节 / 题集 / 课件 三组导航（可拖宽，拖到阈值吸附收起；收起态留出分隔间隙，对齐 AI 文书） */}
        <div
          ref={sessionsBoxRef}
          className={cn(
            "shrink-0 overflow-hidden transition-[width,margin] duration-200 ease-out",
            sessionsCollapsed && "mr-3",
          )}
          style={{
            width: sessionsCollapsed
              ? SESSIONS_W.collapsed
              : dragRef.current?.mode === "sessions" && dragRef.current.lastW
                ? dragRef.current.lastW
                : sessionsPx,
            transitionDuration:
              dragRef.current?.mode === "sessions"
                ? snapAnim === "collapse"
                  ? "200ms"
                  : snapAnim === "expand"
                    ? "150ms"
                    : "0ms"
                : undefined,
          }}
        >
          {sessionsCollapsed ? (
            <RailCollapsed onExpand={() => setSessionsCollapsed(false)} />
          ) : (
            <RailLeft
              course={railCourse}
              chapters={railChapters}
              courseware={courseware}
              active={active}
              activeChapterId={railActiveId}
              activeAnchor={railActiveAnchor}
              nav={nav}
              uploading={uploading}
              onNav={commitNav}
              onCollapse={() => setSessionsCollapsed(true)}
              onEdit={enterEdit}
              editDisabled={docMode !== "read" || chat.busy}
              onOpenChapter={openChapter}
              onOpenSection={openChapterSection}
              onOpenQuiz={openQuiz}
              onOpenFile={openFile}
              onUploadPick={(files) => void uploadCourseware(files)}
              threads={chat.threads}
              activeThreadId={chat.activeThreadId}
              versionCount={liveVersionCount}
              onNewThread={() => {
                if (chatChapter) chat.newThread(chatChapter.id);
              }}
              onOpenThread={(t) => {
                chat.openThread(t);
                const c = snapshot.chapters.find((x) => x.id === t.chapterId);
                if (c && c.id !== chatChapter?.id) openChapter(c);
              }}
              onDeleteThread={(t) => setDeleteThreadConfirm(t)}
              onOpenGraph={() => setGraphOpen(true)}
              uploadInputRef={uploadInputRef}
            />
          )}
        </div>
        <PaneSash active={resizing === "sessions"} onDown={startDrag("sessions")} />

        {/* 中区：浏览器式标签页 + 内容（切标签不卸载，PDF 滚动位置保留） */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl border-[0.5px] border-black/10 bg-white shadow-xs">
          <TabStrip
            tabs={tabs}
            activeId={activeId}
            onSelect={selectTab}
            onClose={closeTab}
            onCloseLeft={closeLeft}
            onCloseRight={closeRight}
            onCloseOthers={closeOthers}
            onCloseAll={closeAll}
            dirtyDoc={dirty}
          />
          <div className="min-h-0 flex-1">
            {tabs.map((t) => (
              <div key={t.id} className={cn("h-full", t.id === activeId ? "" : "hidden")}>
                {t.kind === "doc" ? (
                  docMode === "read" ? (
                    <DocView
                      courseName={snapshot.name}
                      intro={snapshot.intro}
                      chapters={displayChapters}
                      figureMap={figureMap}
                      scrollTarget={scrollTarget}
                      active={t.id === activeId}
                      onVisibleChapter={handleVisibleChapter}
                    />
                  ) : (
                    <DocEditor
                      courseId={course.id}
                      courseName={snapshot.name}
                      initialMd={snapshot.md}
                      initialLine={editorJump?.line ?? 1}
                      jump={editorJump}
                      figureMap={figureMap}
                      mode={docMode}
                      active={t.id === activeId}
                      scrollTarget={scrollTarget}
                      apiRef={editorApiRef}
                      onDirtyChange={setDirty}
                      onOutline={handleOutline}
                      onCursorLine={handleCursorLine}
                      onVisibleChapter={handleDraftVisible}
                      onModeChange={changeDocMode}
                      onSaved={handleSaved}
                      onRequestDone={() => (dirty ? setDoneConfirm(true) : exitEdit())}
                    />
                  )
                ) : t.kind === "file" ? (
                  <FileView file={fileById.get(t.refId)} />
                ) : (
                  <QuizPlaceholder sub={t.refId} />
                )}
              </div>
            ))}
            {tabs.length === 0 ? (
              <div className="flex h-full items-center justify-center text-[12px] text-neutral-400">
                从左侧打开正文或课件
              </div>
            ) : null}
          </div>
        </div>

        {/* 右栏：章节辅助对话（上下文=最后读到的章）；可拖宽，拖到阈值吸附收起成窄条（镜像左栏同一套动效） */}
        {wide && chatChapter ? (
          <>
            <PaneSash active={resizing === "chat"} onDown={startDrag("chat")} />
            <div
              ref={chatBoxRef}
              className="ml-2 shrink-0 overflow-hidden transition-[width] duration-200 ease-out"
              style={{
                width: chatCollapsed
                  ? SESSIONS_W.collapsed
                  : dragRef.current?.mode === "chat" && dragRef.current.lastW
                    ? dragRef.current.lastW
                    : chatWidth,
                transitionDuration:
                  dragRef.current?.mode === "chat"
                    ? snapAnim === "collapse"
                      ? "200ms"
                      : snapAnim === "expand"
                        ? "150ms"
                        : "0ms"
                    : undefined,
              }}
            >
            {!chatCollapsed ? (
              <aside className="flex h-full w-full flex-col overflow-hidden rounded-xl border-[0.5px] border-black/10 bg-white shadow-xs">
                <ChatPane
                  messages={
                    chat.activeThreadId != null
                      ? chat.messagesByThread[chat.activeThreadId] ?? []
                      : []
                  }
                  streaming={chat.streaming}
                  streamPhase={chat.streamPhase}
                  liveThought={chat.liveThought}
                  liveThoughtSegs={chat.liveThoughtSegs}
                  liveExec={chat.liveExec}
                  liveText={chat.liveText}
                  parked={chat.parked}
                  pendingAction={chat.pendingAction}
                  canSend={!chat.busy}
                  runHere={
                    chat.spectateId === chatChapter.id ||
                    (!chat.spectateId &&
                      (chat.runChapterRef.current === null || chat.runChapterRef.current === chatChapter.id))
                  }
                  scrollKey={`course-chapter-${chatChapter.id}`}
                  figureMap={figureMap}
                  courseware={courseware}
                  uploading={uploading}
                  onUploadPick={(files) => void uploadCourseware(files)}
                  selections={selections}
                  onRemoveSelection={removeSelection}
                  onClearSelections={clearSelections}
                  onSend={(text, quote, attachments, images) => void sendChat(text, quote, attachments, images)}
                  onResumeAsk={(answers) => {
                    if (chat.parked) void chat.resumeAsk(chatChapter.id, chat.parked, answers);
                  }}
                  onGateConfirm={() => {
                    if (chat.parked) void chat.confirmGate(chatChapter.id, chat.parked);
                  }}
                  onGateStop={() => {
                    if (chat.parked) chat.abandonGate(chatChapter.id, chat.parked);
                  }}
                  onStop={() => chat.stopStreaming()}
                  onEditRerun={(fromId, text, extra) => void chat.editRerun(chatChapter.id, fromId, text, extra)}
                  onCollapse={() => setChatCollapsed(true)}
                  sessionChips={
                    chat.activeThreadId != null ? chat.attachmentsByThread[chat.activeThreadId] : undefined
                  }
                  onOpenSessionChip={async (chip): Promise<Preview | null> => {
                    const ownerId = chat.activeThreadId;
                    if (!ownerId) return null;
                    if (chip.sourceId != null) {
                      const url = `/api/learn/files/${chip.sourceId}`;
                      try {
                        const head = await fetch(url, { method: "HEAD" });
                        if (!head.ok) {
                          toast.error("文件已丢失，无法预览");
                          return null;
                        }
                      } catch {
                        toast.error("无法访问文件");
                        return null;
                      }
                      return previewForFile(chip.name, chip.ext, chip.sourceId, url);
                    }
                    // 本地件原件不落库：取正文快照（条目可能已被移出会话——取不到提示而不是白屏）
                    const res = await fetch(`/api/ai/attachments?scope=course&ownerId=${ownerId}&key=${encodeURIComponent(chip.key)}`);
                    if (!res.ok) {
                      toast.error("该附件已不在会话附件中，无法预览");
                      return null;
                    }
                    const text = await res.text();
                    const bytes = new TextEncoder().encode(text);
                    let bin = "";
                    bytes.forEach((b) => (bin += String.fromCharCode(b)));
                    return {
                      kind: "text",
                      id: 0,
                      name: chip.name,
                      ext: chip.ext || "txt",
                      src: `data:text/plain;charset=utf-8;base64,${btoa(bin)}`,
                    };
                  }}
                  onRemoveSessionChip={(key) => {
                    const ownerId = chat.activeThreadId;
                    if (!ownerId) return;
                    void fetch("/api/ai/attachments", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ scope: "course", ownerId, key }),
                    })
                      .then((r) => r.json() as Promise<{ ok?: boolean; removedName?: string; attachments?: import("@/components/chat/composer").SessionChip[] }>)
                      .then((j) => {
                        if (!j.ok) throw new Error("移除失败");
                        if (j.attachments) chat.syncAttachments(ownerId, j.attachments as SessionChip[]);
                        if (j.removedName) toast.success(`已移出本会话附件：「${j.removedName}」`);
                      })
                      .catch((e) => toast.error(e instanceof Error ? e.message : "移除失败"));
                  }}
                />
              </aside>
            ) : (
              <div className="flex h-full w-full flex-col items-center gap-2 bg-sidebar py-2">
                <button
                  type="button"
                  onClick={() => setChatCollapsed(false)}
                  aria-label="展开对话"
                  className="flex size-9 items-center justify-center rounded-xl bg-sidebar text-sidebar-foreground/40 shadow-[0_0_1px_0_rgba(0,0,0,0.2),0_2px_8px_0_rgba(0,0,0,0.06)] transition-colors hover:text-sidebar-foreground"
                >
                  <PanelRightOpen size={16} />
                </button>
              </div>
            )}
            </div>
          </>
        ) : null}
      </div>

      <ConfirmDialog
        open={closeConfirm != null}
        {...unsavedDocDialog}
        confirmText="保存并关闭"
        onCancel={() => setCloseConfirm(null)}
        onSecondary={() => {
          const current = closeConfirm;
          if (!current) return;
          setCloseConfirm(null);
          setDirty(false);
          setDocMode("read");
          setEditorJump(null);
          setScrollTarget(null);
          restoreNavExpanded();
          commit(current.next, current.nextActive);
        }}
        onConfirm={() => {
          const current = closeConfirm;
          if (!current) return;
          setCloseConfirm(null);
          void (async () => {
            const result = await editorApiRef.current?.save();
            if (!result) return;
            setDirty(false);
            setDocMode("read");
            setEditorJump(null);
            setScrollTarget(null);
            restoreNavExpanded(result.chapters);
            commit(current.next, current.nextActive);
          })();
        }}
      />
      <ConfirmDialog
        open={doneConfirm}
        {...unsavedDocDialog}
        confirmText="保存并退出"
        onCancel={() => setDoneConfirm(false)}
        onSecondary={() => {
          setDoneConfirm(false);
          exitEdit();
        }}
        onConfirm={() => {
          setDoneConfirm(false);
          void (async () => {
            const result = await editorApiRef.current?.save();
            if (result) exitEdit(result.chapters);
          })();
        }}
      />
      <ConfirmDialog
        open={deleteThreadConfirm != null}
        tone="danger"
        title="删除对话"
        description={`删除「${deleteThreadConfirm?.title ?? ""}」及其全部对话记录，无法恢复。`}
        confirmText="删除"
        onCancel={() => setDeleteThreadConfirm(null)}
        onConfirm={() => {
          const t = deleteThreadConfirm;
          setDeleteThreadConfirm(null);
          if (t) void chat.deleteThread(t);
        }}
      />
      {graphOpen ? (
        <CourseVersionGraph
          courseId={course.id}
          courseName={snapshot.name}
          onRestored={handleRestoredMd}
          onClose={() => setGraphOpen(false)}
        />
      ) : null}
      {quotePickBar}
    </TooltipProvider>
  );
}
