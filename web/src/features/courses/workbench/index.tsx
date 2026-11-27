"use client";

import { useRouter } from "next/navigation";
import { ArrowDown, CopyPlus, Files, Pencil, PanelRightOpen, Presentation, RefreshCw, Save, Square } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "@/lib/toast";
import { useSmoothText } from "@/lib/use-smooth-text";
import { useStickBottom } from "@/lib/use-stick-bottom";
import { cn } from "@/lib/utils";
import { putSetting } from "@/lib/synced-storage";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { PaneSash } from "@/components/ui/pane-sash";
import { TooltipProvider } from "@/components/ui/tooltip";
import { usePaneLayout, SESSIONS_W, SHARED_LAYOUT_KEY } from "@/hooks/use-pane-layout";
import { readSessionMemory, removeSessionMemory, writeSessionMemory } from "@/hooks/use-scroll-memory";
import type { PaneLayoutSnapshot } from "@/lib/pane-layout-cookie";
import { chapterAnchor, chapterAnchorPrefix, flattenHeadings, parseDraft, parseHeadings, replaceChapterBlockAt, type DraftDoc } from "@/features/courses/md";
import { type FigureMap, StreamingMarkdownView } from "@/features/courses/md-view";
import { ReviewTaskBar } from "@/features/courses/review/task-bar";
import { GenerationFlow } from "@/features/courses/review/generation-flow";
import { useCourseReview } from "@/features/courses/review/use-review";
import { ChatPane } from "@/features/courses/chat/pane";
import type { ComposerAttachment, ComposerImage, SessionChip } from "@/components/chat/composer";
import { previewForFile, type Preview } from "@/components/preview/file-preview";
import { useCourseChat, type CourseChatMsg, type CourseThread } from "@/features/courses/chat/use-course-chat";
import { useQuoteExcerpt } from "@/hooks/use-quote-excerpt";
import { CourseVersionGraph } from "@/features/courses/workbench/version-graph";
import { DocEditor, type DocEditorApi, type DocSaveResult } from "@/features/courses/workbench/editor";
import { type CourseTab, type QuizSub, type WorkbenchChapter, type WorkbenchFile, tabId } from "@/features/courses/workbench/tabs";
import { compileCoursewareCompare, DEFAULT_COURSEWARE_SORT, readCoursewareCustom, readCoursewareSort, sortCourseware, subscribeCoursewareSort } from "@/features/courses/courseware-sort";
import { DocView, FileView, TabStrip, type DocScrollTarget } from "@/features/courses/workbench/panes";
import { QuizPane } from "@/features/courses/quiz/ui/quiz-pane";
import { RailCollapsed, RailLeft, type NavState } from "@/features/courses/workbench/rails";
import { ManagePage } from "@/features/courses/manage/manage-page";

/** 文档内位置：章下标 + 小节下标 + 从当前锚点到下一锚点的比例（0–1） */
type DocSpot = { chapterIndex: number; headingIndex: number | null; fraction: number };

type DocViewMemory = { chapterId: number; headingAnchor: string | null; fraction: number; atBottom: boolean };
type EditorMemory = { md: string; baselineMd: string; line: number; mode: "edit" | "preview" };

const docMemoryKey = (courseId: number) => `learn-doc-position:${courseId}`;
const editorMemoryKey = (courseId: number) => `learn-editor-draft:${courseId}`;

function readDocMemory(courseId: number) {
  return readSessionMemory<DocViewMemory>(docMemoryKey(courseId));
}

function docTargetFromMemory(courseId: number, chapters: WorkbenchChapter[]): DocScrollTarget | null {
  const memory = readDocMemory(courseId);
  if (!memory) return null;
  const chapter = chapters.find((item) => item.id === memory.chapterId) ?? (memory.atBottom ? chapters[chapters.length - 1] : undefined);
  if (!chapter) return null;
  const flat = flattenHeadings(parseHeadings(chapter.content));
  const headingIndex = headingIndexFromAnchor(memory.headingAnchor);
  const heading = headingIndex != null && flat.some((item) => item.index === headingIndex) ? headingIndex : null;
  const anchor = heading == null ? chapterAnchorPrefix(chapter.id) : chapterAnchor(chapter.id, heading);
  const position = heading == null ? -1 : flat.findIndex((item) => item.index === heading);
  let nextAnchor: string | null = null;
  if (heading == null) nextAnchor = flat[0] ? chapterAnchor(chapter.id, flat[0].index) : null;
  else if (flat[position + 1]) nextAnchor = chapterAnchor(chapter.id, flat[position + 1].index);
  if (!nextAnchor) {
    const next = chapters[chapters.findIndex((item) => item.id === chapter.id) + 1];
    if (next) nextAnchor = chapterAnchorPrefix(next.id);
  }
  return { anchor, nextAnchor, fraction: memory.fraction, instant: true, bottom: memory.atBottom, nonce: 0 };
}

/** 拖拽中的面板状态（usePaneLayout.dragRef 的渲染所需子集） */
type PaneDragRef = { current: { mode: "sessions" | "chat"; lastW: number; chatW?: number } | null };

/** 左栏面板宽快照（writer 同款直读）：拖拽 DOM 直改跟手，重渲读它防跨阈值/松手时跳宽 */
function sessionsBoxStyleOf(dragRef: PaneDragRef, collapsed: boolean, px: number, stable: boolean) {
  const drag = dragRef.current;
  return {
    width: drag?.mode === "sessions" && drag.lastW ? drag.lastW : collapsed ? SESSIONS_W.collapsed : px,
    transitionDuration: drag?.mode === "sessions" || !stable ? "0ms" : undefined,
  };
}

/** 右栏面板宽快照：chat 拖拽用实时宽；sessions 拖拽用中区预览宽（松手后与 DOM 逐像素一致） */
function chatBoxStyleOf(dragRef: PaneDragRef, collapsed: boolean, px: number, stable: boolean) {
  const drag = dragRef.current;
  return {
    width:
      drag?.mode === "chat" && drag.lastW
        ? drag.lastW
        : collapsed
          ? SESSIONS_W.collapsed
          : drag?.mode === "sessions" && drag.chatW
            ? drag.chatW
            : px,
    transitionDuration: drag?.mode === "chat" || !stable ? "0ms" : undefined,
  };
}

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
 * 右栏独立对话常驻（课件/题集标签下不消失；面板默认展开，面板内可收起成窄条、窄条可再展开，镜像左栏）。
 */
export function Workbench({
  course,
  intro,
  chapters,
  files,
  chatByThread,
  threads: initialThreads,
  versionCount,
  layout,
}: {
  course: { id: number; name: string };
  /** 课程导语：第一个 ## 之前的原文（正文全文已改为进编辑时按需拉取，不随 SSR 载荷走） */
  intro: string;
  chapters: WorkbenchChapter[];
  files: WorkbenchFile[];
  /** 按线程分组的对话消息 */
  chatByThread: Record<string, CourseChatMsg[]>;
  /** 历史对话线程（按最近活跃倒序） */
  threads: CourseThread[];
  /** 版本图谱入口角标：课程版本数（一门课一条链） */
  versionCount: number;
  /** SSR 首帧直出用的布局 cookie 快照（page 读 cookie 传入） */
  layout?: PaneLayoutSnapshot;
}) {
  const router = useRouter();

  // 课程正文的本地快照：保存后由保存结果直接更新，不等 router.refresh 的往返；
  // md 初始为空串，首次进编辑器（或 AI 改章合并、版本恢复）时才从 /md 接口拉取
  const [snapshot, setSnapshot] = useState(() => ({ name: course.name, md: "", chapters, intro }));

  // 标签页：挂载先恢复 ls 记忆（校验章节/课件仍存在），没有记忆默认开第一章；
  // 持久化只在变更动作里同步写（StrictMode 双挂载下 effect 持久化会用过期 state 覆盖 ls）
  const tabsKey = `learn-tabs-${course.id}`;
  const [tabs, setTabs] = useState<CourseTab[]>([]);
  const [activeId, setActiveId] = useState("");
  /** 题集只有一个标签，左栏三行只切页内段；关标签再开回到上次那段 */
  const [quizSub, setQuizSub] = useState<QuizSub>("practice");
  /** 「去练习」带来的定位载荷：nonce 变化驱动题集面板滚到新题并闪光 */
  const [quizFocus, setQuizFocus] = useState<{ questionIds: number[]; nonce: number } | null>(null);
  const quizFocusNonce = useRef(0);

  function commit(next: CourseTab[], nextActive: string, nextQuizSub: QuizSub = quizSub) {
    setTabs(next);
    setActiveId(nextActive);
    putSetting(tabsKey, JSON.stringify({ tabs: next, active: nextActive, quizSub: nextQuizSub }));
  }
  function changeQuizSub(next: QuizSub) {
    setQuizSub(next);
    putSetting(tabsKey, JSON.stringify({ tabs, active: activeId, quizSub: next }));
  }

  // 左栏折叠记忆：同样在变更动作里同步写 ls
  const navKey = `learn-nav-${course.id}`;
  const [nav, setNav] = useState<NavState>({ chaptersOpen: true, coursewareOpen: true, threadsOpen: true, expanded: [] });
  function commitNav(next: NavState) {
    setNav(next);
    putSetting(navKey, JSON.stringify(next));
  }

  const [scrollTarget, setScrollTarget] = useState<DocScrollTarget | null>(null);
  const scrollNonce = useRef(0);
  const docMemoryRef = useRef<DocViewMemory | null>(null);
  const docMemoryTimer = useRef<number | null>(null);
  const flushDocMemory = useCallback(() => {
    if (docMemoryTimer.current) window.clearTimeout(docMemoryTimer.current);
    docMemoryTimer.current = null;
    if (docMemoryRef.current) writeSessionMemory(docMemoryKey(course.id), docMemoryRef.current);
  }, [course.id]);
  /** 运行/观战中的章（busy 时滚动探查不得把阅读高亮从运行章上撬走） */
  const busyChapterRef = useRef<number | null>(null);
  const [activeChapterId, setActiveChapterId] = useState<number | null>(snapshot.chapters[0]?.id ?? null);
  /** 当前可见小节的锚点（滚动同步；无小节时为 null） */
  const [activeHeading, setActiveHeading] = useState<string | null>(null);
  /** 小节内进度只进 ref：随滚动每帧变化，放 state 会把整棵工作台重渲 */
  const activeFractionRef = useRef(0);
  const draftFractionRef = useRef(0);

  useLayoutEffect(() => {
    const memory = readDocMemory(course.id);
    if (!memory) return;
    docMemoryRef.current = memory;
    const target = docTargetFromMemory(course.id, snapshot.chapters);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (target) setScrollTarget(target);
    setActiveChapterId((current) => snapshot.chapters.some((chapter) => chapter.id === memory.chapterId) ? memory.chapterId : current);
    setActiveHeading(memory.headingAnchor);
    activeFractionRef.current = memory.fraction;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [course.id]);
  useEffect(() => () => flushDocMemory(), [flushDocMemory]);

  /** 正文状态：阅读 / 源码 / 草稿预览；独立对话不随正文模式切换 */
  const [docMode, setDocMode] = useState<"read" | "edit" | "preview">("read");
  const [dirty, setDirty] = useState(false);
  /** 服务端事实源采纳：生成提交 / 其它窗口改动后 router.refresh 换来新章节，未在编辑时采纳
   *  （脏编辑期间不采纳，退出编辑后下一轮渲染对齐）；按 props 引用 identity 对比，正文 md 不再随 props 走 */
  const prevServerRef = useRef({ chapters, intro });
  if (prevServerRef.current.chapters !== chapters && !dirty) {
    prevServerRef.current = { chapters, intro };
    setSnapshot((snap) => ({ ...snap, name: course.name, chapters, intro }));
    setActiveChapterId((cur) => (chapters.some((c) => c.id === cur) ? cur : chapters[0]?.id ?? null));
  }
  const [draft, setDraft] = useState<DraftDoc>(() => parseDraft(""));
  /** md 是否已拉到本地：读态永远用不到，进编辑器前才需要 */
  const mdReadyRef = useRef(false);
  const [mdLoading, setMdLoading] = useState(false);
  const snapshotRef = useRef(snapshot);
  useEffect(() => {
    snapshotRef.current = snapshot;
  });
  /** 正文全文按需拉取：只在进编辑器时调用（读态用章节行，不用 md） */
  const loadMd = useCallback(async (): Promise<string | null> => {
    if (mdReadyRef.current) return snapshotRef.current.md;
    setMdLoading(true);
    try {
      const res = await fetch(`/api/learn/courses/${course.id}/md`);
      const j = (await res.json()) as { ok?: boolean; md?: string; error?: string };
      if (!res.ok || !j.ok || typeof j.md !== "string") throw new Error(j.error ?? "正文加载失败");
      const intro = parseDraft(j.md).intro;
      mdReadyRef.current = true;
      setSnapshot((snap) => (snap.md === j.md ? snap : { ...snap, md: j.md as string, intro }));
      return j.md;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "正文加载失败");
      return null;
    } finally {
      setMdLoading(false);
    }
  }, [course.id]);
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
  /** 同名上传的覆盖 / 并存询问（预检在 uploadCourseware；覆盖由服务端摘旧映射后换字节） */
  const [overwriteAsk, setOverwriteAsk] = useState<{ files: File[] } | null>(null);
  /** 课件批量生成（发起与观战）：流程在课件管理标签原位直播，任务条双挂载在对话面板头 / 空课程中区卡 */
  const review = useCourseReview(course.id);
  /** 确认停止生成：发起者点停止钮先确认，确认后整批不提交 */
  const [stopConfirm, setStopConfirm] = useState(false);
  /** 观战端点返回只是退出直播视图（不停止服务端任务）：记下退出的是哪一轮，新一轮运行重新进入直播 */
  const [spectateExitedRun, setSpectateExitedRun] = useState<number | null>(null);
  const reviewBusy = review.state.phase === "running" || review.state.phase === "spectating";
  /** 正在生成的课件 id（并行读取时可能多行同时显示「生成中」） */
  const runningFileIds = useMemo(
    () => new Set(review.state.files.filter((f) => f.status === "parsing" || f.status === "writing").map((f) => f.id)),
    [review.state.files],
  );
  /** 流程原位显示：本轮直播未手动退出就一直显示（发起者与观战同规则，退出后生成钮变「查看生成直播」可回） */
  const showFlow =
    (reviewBusy || review.state.phase === "done") && spectateExitedRun !== review.state.runSeq;
  // 直播卡覆盖会卸载正文视图：清掉陈旧跳转目标，返回正文时由阅读位置记忆接管落位
  // （渲染期按前值调整 state：只在 showFlow 翻真那一帧清一次，不进 effect）
  const [prevShowFlow, setPrevShowFlow] = useState(showFlow);
  if (showFlow !== prevShowFlow) {
    setPrevShowFlow(showFlow);
    if (showFlow) setScrollTarget(null);
  }
  /** 版本图谱弹窗（按章） */
  const [graphOpen, setGraphOpen] = useState(false);
  /** rail 的版本计数：对话轮收尾即时拉版本链元数据；保存/恢复走 router.refresh 后采纳服务端 prop */
  const [liveVersionCount, setLiveVersionCount] = useState(versionCount);
  const [adoptedCount, setAdoptedCount] = useState(versionCount);
  if (versionCount !== adoptedCount) {
    setAdoptedCount(versionCount);
    setLiveVersionCount(versionCount);
  }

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
  const handleVisibleChapter = useCallback((id: number, heading: string | null, fraction: number, atBottom: boolean) => {
    activeFractionRef.current = fraction;
    docMemoryRef.current = { chapterId: id, headingAnchor: heading, fraction, atBottom };
    if (docMemoryTimer.current) window.clearTimeout(docMemoryTimer.current);
    docMemoryTimer.current = window.setTimeout(flushDocMemory, 180);
    setActiveChapterId((prev) => {
      // 运行/观战期间 AI 正在直播写当前章：直播增量把文档撑高，底部夹紧的滚动位置不再贴底，
      // 探查会瞬时误判回上一章——busy 时锁住运行章这个上下文，结束后下一次滚动自然校准
      const busy = busyChapterRef.current;
      if (busy != null && prev === busy && id !== busy) return prev;
      return prev === id ? prev : id;
    });
    setActiveHeading((prev) => (prev === heading ? prev : heading));
  }, [flushDocMemory]);
  const [wide, setWide] = useState(true);
  const [uploading, setUploading] = useState(false);
  // 三栏拖拽契约（AI 文书同款 usePaneLayout）：左栏/右栏按比例持久化，拖到哪停哪不回弹；
  // 左栏阈值按章节树调优：collapsePx=200（长标题+缩进低于 200px 剩不下几个字）、expandPx=230（迟滞带 30px，防边界抖动）、上限 42%（宽到 42% 已盖住中栏正文）；
  // 默认比例按 1280px 基准标定（左栏 256、右栏对话 400），与现行固定宽等值；
  // 布局记忆与 AI 文书共用同一个键（SHARED_LAYOUT_KEY）：在课程这边拖拽，AI 文书那边同步生效，反之亦然
  const { sessionsPx, sessionsCollapsed, setSessionsCollapsed, chatWidth, chatCollapsed, setChatCollapsed, resizing, dragRef, workbenchRef, sessionsBoxRef, chatBoxRef, startDrag, layoutStable } = usePaneLayout(
    SHARED_LAYOUT_KEY,
    400 / 1024,
    0,
    { rightDrag: true, defaultSessionsRatio: 256 / 1280, sessions: { collapsePx: 200, expandPx: 230, maxRatio: 0.42 }, initial: layout },
  );
  /** 章节对话（writer 同机制）：思考流 / ask_user / 编辑态门禁 / write_chapter 直改本章 / 停止 / 编辑重发 */
  const initialByThread = useMemo(
    () => Object.fromEntries(Object.entries(chatByThread).map(([k, v]) => [Number(k), v as CourseChatMsg[]])),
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
    let restored: { tabs: CourseTab[]; active: string; quizSub: QuizSub } | null = null;
    try {
      const raw = localStorage.getItem(tabsKey);
      if (raw) {
        const saved = JSON.parse(raw) as { tabs?: CourseTab[]; active?: string | null; quizSub?: QuizSub };
        // 旧版一章一标签的记忆不再恢复；正文统一由一个 doc 标签承载
        const others: CourseTab[] = [];
        for (const t of saved.tabs ?? []) {
          if (t.kind === "file" && files.some((f) => f.id === t.refId)) others.push(t);
          else if (t.kind === "quiz") others.push(t);
          else if (t.kind === "manage") others.push(t);
        }
        // 防御去重：历史 ls 可能存过重复 id（如覆盖上传后旧版本重复开标签）
        const seenIds = new Set<string>();
        const deduped = others.filter((t) => (seenIds.has(t.id) ? false : (seenIds.add(t.id), true)));
        const nextTabs: CourseTab[] = [
          ...(chapters.length ? [{ id: tabId.doc, kind: "doc" as const, title: course.name }] : []),
          ...deduped,
        ];
        if (nextTabs.length) {
          restored = {
            tabs: nextTabs,
            active: nextTabs.some((t) => t.id === saved.active) ? saved.active! : nextTabs[0].id,
            quizSub: saved.quizSub === "wrong" || saved.quizSub === "fav" ? saved.quizSub : "practice",
          };
        }
      }
    } catch {
      // 坏数据当没有记忆处理
    }
    if (!restored) {
      restored = chapters.length
        ? { tabs: [{ id: tabId.doc, kind: "doc", title: course.name }], active: tabId.doc, quizSub: "practice" }
        : { tabs: [], active: "", quizSub: "practice" };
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

    const editorMemory = readSessionMemory<EditorMemory>(editorMemoryKey(course.id));
    if (editorMemory && typeof editorMemory.md === "string" && typeof editorMemory.baselineMd === "string") {
      const restoredDraft = parseDraft(editorMemory.md);
      if (restoredDraft.chapters.length) {
        mdReadyRef.current = true;
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setSnapshot((snap) => ({ ...snap, md: editorMemory.md, intro: restoredDraft.intro }));
        setDraft(restoredDraft);
        setDirty(editorMemory.md !== editorMemory.baselineMd);
        setDocMode(editorMemory.mode === "preview" ? "preview" : "edit");
        setEditorJump({ line: Math.max(1, editorMemory.line || 1), nonce: ++editorJumpNonce.current });
      }
    }

    // 挂载期一次性恢复 ls 记忆（外部系统初值回填，规则对这种场景误报）
    if (restored) {
      const activeTab = restored.tabs.find((t) => t.id === restored!.active);
      if (activeTab?.kind === "file") restoredNav = { ...restoredNav, coursewareOpen: true };
      setQuizSub(restored.quizSub);
      commit(restored.tabs, restored.active, restored.quizSub);
    }
    commitNav(restoredNav);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fileById = useMemo(() => new Map(files.map((f) => [f.id, f])), [files]);
  const figureMap = useMemo<FigureMap>(() => {
    const map: FigureMap = {};
    for (const f of files) if (f.kind === "figure") map[f.name.toLowerCase()] = f.id;
    // 写作期直接落库的新图：运行注册表 figures 帧并入，直播预览立即用真图
    for (const f of review.state.figures) map[f.name.toLowerCase()] = f.id;
    return map;
  }, [files, review.state.figures]);
  const courseware = useMemo(() => files.filter((f) => f.kind === "courseware"), [files]);
  // 侧栏课件列表与管理页共用同一份排序偏好（useSyncExternalStore 跨组件同步）；生成选择的顺序也来自这份序
  const sortPref = useSyncExternalStore(subscribeCoursewareSort, () => readCoursewareSort(course.id), () => DEFAULT_COURSEWARE_SORT);
  const customHint = useSyncExternalStore(subscribeCoursewareSort, () => readCoursewareCustom(course.id), () => "");
  // 面板保存的是比较函数代码：编译后传给排序器，编译失败回退名称自然序
  const customCompare = useMemo(
    () => (sortPref.key === "custom" ? (compileCoursewareCompare<WorkbenchFile>(customHint) ?? undefined) : undefined),
    [sortPref.key, customHint],
  );
  const sortedCourseware = useMemo(() => sortCourseware(courseware, sortPref, customCompare), [courseware, sortPref, customCompare]);
  // 直播预览平滑渲染（同 GenerationFlow）：打字机口径消费 250ms 攒批的目标文本
  const smoothArtifact = useSmoothText(review.state.liveArtifact ?? "");
  const liveStickRef = useRef<HTMLDivElement>(null);
  const { follow: liveFollow, scrollToBottom: liveScrollToBottom } = useStickBottom(
    liveStickRef,
    reviewBusy && !!review.state.liveArtifact,
  );

  const active = tabs.find((t) => t.id === activeId) ?? null;

  function openTab(t: CourseTab) {
    commit(tabs.some((x) => x.id === t.id) ? tabs : [...tabs, t], t.id);
  }
  const docTab = { id: tabId.doc, kind: "doc" as const, title: snapshot.name };
  /** 空课程生成完成后（router.refresh 带回章节）：自动开正文标签；已有章节的关全部不在此列 */
  const hadChaptersRef = useRef(snapshot.chapters.length > 0);
  useEffect(() => {
    const has = snapshot.chapters.length > 0;
    if (has && !hadChaptersRef.current && !tabs.length) {
      commit([docTab], tabId.doc);
    }
    hadChaptersRef.current = has;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshot.chapters.length]);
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

  async function enterEdit() {
    if (docMode !== "read" || mdLoading) return;
    if (!snapshot.chapters.length) {
      toast.error("还没有章节——先在左栏课件行点「生成」");
      return;
    }
    // 每次进编辑器都拉最新全文：别窗口 / AI 改过的内容不靠 refresh 往返对齐
    const md = await loadMd();
    if (md == null) return;
    const next = parseDraft(md);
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
    editorApiRef.current?.discardMemory();
    removeSessionMemory(editorMemoryKey(course.id));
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
  const openQuiz = (sub: QuizSub, focus?: { questionIds: number[]; chapterId: number }) => {
    setQuizSub(sub);
    setQuizFocus(focus ? { questionIds: focus.questionIds, nonce: ++quizFocusNonce.current } : null);
    openTab({ id: "quiz", kind: "quiz", refId: sub, title: "题集" });
  };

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
    closeTabs([id]);
  }
  /** 关闭一批标签（单关与删课件后的批关共用）：被关的若是激活标签，落到它原先位置上的标签，没有则最后一个 */
  function closeTabs(ids: string[]) {
    if (!tabs.some((t) => ids.includes(t.id))) return;
    const next = tabs.filter((t) => !ids.includes(t.id));
    if (!ids.includes(activeId)) {
      guardedCommit(next, activeId);
      return;
    }
    const keptBefore = tabs
      .slice(0, tabs.findIndex((t) => t.id === activeId))
      .filter((t) => !ids.includes(t.id)).length;
    guardedCommit(next, next[Math.min(keptBefore, next.length - 1)]?.id ?? "");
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
  async function postCourseware(list: File[], overwrite: boolean) {
    const fd = new FormData();
    for (const f of list) fd.append("files", f);
    if (overwrite) fd.append("overwrite", "1");
    setUploading(true);
    try {
      const res = await fetch(`/api/learn/courses/${course.id}/files`, { method: "POST", body: fd });
      const j = (await res.json()) as {
        ok: boolean;
        error?: string;
        created?: { id: number; name: string; ext: string }[];
        overwritten?: { id: number; name: string; ext: string }[];
        exists?: { id: number; name: string }[];
        failed?: { name: string; error: string }[];
      };
      if (!res.ok || !j.ok) throw new Error(j.error ?? "上传失败");
      if (j.exists?.length) toast.info(`${j.exists.map((f) => f.name).join("、")}：文件已存在`);
      if (j.failed?.length) {
        toast.error(j.failed.map((f) => `${f.name}：${f.error}`).join("；"));
      }
      // 新登记与覆盖的行都要落标签；覆盖场景行 id 不变，已有同名标签只聚焦不重复开
      const landed = [...(j.created ?? []), ...(j.overwritten ?? [])];
      if (landed.length) {
        commitNav({ ...nav, coursewareOpen: true });
        const added = landed
          .map((c) => ({ id: tabId.file(c.id), kind: "file" as const, refId: c.id, title: c.name, ext: c.ext }))
          .filter((t) => !tabs.some((x) => x.id === t.id));
        commit(added.length ? [...tabs, ...added] : tabs, tabId.file(landed[0].id));
        // 先落标签再刷新：与删除路径同序，避免 tab 提交与 RSC 刷新竞态导致管理表不更新
        router.refresh();
        toast.success(`已上传 ${landed.length} 个课件`);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "上传失败");
    } finally {
      setUploading(false);
      if (uploadInputRef.current) uploadInputRef.current.value = "";
    }
  }
  function uploadCourseware(list: File[]) {
    if (!list.length) return;
    if (reviewBusy) {
      toast.info("课件生成中，请等生成结束或先停止再上传");
      return;
    }
    // 同名预检忽略大小写：命中则整批交给用户选覆盖 / 并存（选择只作用于重名文件，其余照常上传）
    const names = new Set(courseware.map((f) => f.name.toLocaleLowerCase()));
    if (list.some((f) => names.has(f.name.toLocaleLowerCase()))) {
      setOverwriteAsk({ files: list });
      return;
    }
    void postCourseware(list, false);
  }
  /** 批量生成：点生成即执行，流程在课件管理标签原位直播（已生成的课件由服务端在提交时摘旧重写） */
  function generateFiles(list: WorkbenchFile[]) {
    void review.start(list.map((f) => ({ id: f.id, name: f.name })));
  }
  /** 退出直播视图：运行中只退视图不停止任务（可从行内「查看生成直播」回来）；已完成终态直接关闭 */
  function exitLive() {
    if (review.state.phase === "done") {
      review.dismiss();
      return;
    }
    setSpectateExitedRun(review.state.runSeq);
  }
  async function confirmStop() {
    setStopConfirm(false);
    const outcome = await review.stop();
    // ok：停在流程页等服务端 done(stopped)，由 review 收尾回表并刷新
    if (outcome === "conflict") toast.info("正在提交生成结果，无法停止");
    else if (outcome === "missing") toast.info("生成已经结束");
    else if (outcome === "network") toast.error("停止请求没有送达，请重试");
  }
  const openManage = () => {
    commitNav({ ...nav, coursewareOpen: true });
    openTab({ id: tabId.manage, kind: "manage", title: "课件管理" });
  };

  async function sendChat(text: string, quote: string | null, attachments: ComposerAttachment[], images?: ComposerImage[]) {
    if (activeChapterId == null || chat.busy) return;
    void chat.send(activeChapterId, text, { editing: docMode !== "read", quote, attachments, images });
  }

  /** 批量删除课件：只删课件行和磁盘文件，已生成的正文知识点保留；单个失败继续后续，结束统一关标签、刷新与汇总 */
  async function deleteLearnFiles(list: WorkbenchFile[]) {
    const failed: string[] = [];
    const deleted: string[] = [];
    for (const f of list) {
      try {
        const res = await fetch(`/api/learn/files/${f.id}`, { method: "DELETE" });
        const j = (await res.json()) as { ok?: boolean; error?: string };
        if (!res.ok || !j.ok) throw new Error(j.error ?? "删除失败");
        deleted.push(tabId.file(f.id));
      } catch (e) {
        failed.push(`${f.name}：${e instanceof Error ? e.message : "删除失败"}`);
      }
    }
    closeTabs(deleted);
    router.refresh();
    if (failed.length) {
      toast.error(`已删除 ${deleted.length} 个，${failed.length} 个失败（${failed.join("；")}）`);
    } else {
      toast.success(list.length > 1 ? `已删除 ${list.length} 个课件，知识点保留` : "已删除课件，知识点保留");
    }
  }

  /** AI 写章节的终值合并进本地快照：块级手术与服务端同规则（md 是唯一事实源），不等整页刷新 */
  const handleChapterContent = useCallback(
    (chapterId: number, content: string) => {
      setLiveChapter(null);
      setSnapshot((snap) => {
        const idx = snap.chapters.findIndex((c) => c.id === chapterId);
        if (idx < 0) return snap;
        const chapters = snap.chapters.map((c) => (c.id === chapterId ? { ...c, content } : c));
        // md 还没拉到本地（用户从未进过编辑器）时只更新章节行，md 留给下次进编辑时拉取
        if (!mdReadyRef.current) return { ...snap, chapters };
        const md = replaceChapterBlockAt(snap.md, idx, content);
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
      mdReadyRef.current = true;
      setSnapshot((snap) => ({ ...snap, md, chapters, intro }));
      setActiveChapterId((cur) => (chapters.some((c) => c.id === cur) ? cur : chapters[0]?.id ?? null));
      setActiveHeading(null);
      router.refresh();
    },
    [router],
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

  /** AI 写入期间禁止进入编辑模式（直播写入在阅读态预览进行；编辑态发送会先挂起等确认） */
  const displayChapters = liveChapter
    ? snapshot.chapters.map((c) => (c.id === liveChapter.chapterId ? { ...c, content: liveChapter.content } : c))
    : snapshot.chapters;

  const editingDoc = docMode !== "read";
  const railChapters = editingDoc ? draft.chapters : snapshot.chapters;
  const railCourse = { ...course, name: editingDoc ? draft.title ?? snapshot.name : snapshot.name };
  const railActiveId = editingDoc ? draftHighlight.chapterId : activeChapterId;
  // 「当前正文所在」的锚点指示常驻（docActive 只控制滚动探查，不控制左栏指示）：切到课件/题集标签后停在最后读到的位置
  const railActiveAnchor = editingDoc ? draftHighlight.anchor : activeHeading;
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
            "shrink-0 overflow-hidden transition-[width] duration-200 ease-out",
          )}
          style={sessionsBoxStyleOf(dragRef, sessionsCollapsed, sessionsPx, layoutStable)}
        >
          {sessionsCollapsed ? (
            <RailCollapsed onExpand={() => setSessionsCollapsed(false)} />
          ) : (
            <RailLeft
              course={railCourse}
              chapters={railChapters}
              courseware={sortedCourseware}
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
              quizSub={quizSub}
              onOpenFile={openFile}
              onUploadPick={(files) => void uploadCourseware(files)}
              onOpenManage={openManage}
              threads={chat.threads}
              activeThreadId={chat.activeThreadId}
              versionCount={liveVersionCount}
              onNewThread={() => {
                if (activeChapterId != null) chat.newThread(activeChapterId);
              }}
              onOpenThread={(t) => {
                chat.openThread(t);
                const c = snapshot.chapters.find((x) => x.id === t.lastContextChapterId);
                if (c) openChapter(c);
              }}
              onDeleteThread={(t) => setDeleteThreadConfirm(t)}
              onOpenGraph={() => setGraphOpen(true)}
              uploadInputRef={uploadInputRef}
              memoryKey={`learn-rail-position:${course.id}`}
            />
          )}
        </div>
        {/* 左栏非卡、中栏是卡：接缝无缝，蓝线贴中栏左边框 */}
        <PaneSash active={resizing === "sessions"} onDown={startDrag("sessions")} line="end" />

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
            memoryKey={`learn-tabstrip-position:${course.id}`}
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
                      memoryKey={editorMemoryKey(course.id)}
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
                  <FileView file={fileById.get(t.refId)} active={active?.id === t.id} />
                ) : t.kind === "manage" ? (
                  <ManagePage
                    files={courseware}
                    courseId={course.id}
                    uploading={uploading}
                    busy={reviewBusy}
                    runningIds={runningFileIds}
                    onUploadPick={(list) => uploadCourseware(list)}
                    onOpenFile={openFile}
                    onBatchGenerate={generateFiles}
                    onWatchLive={() => setSpectateExitedRun(null)}
                    onDeleteFiles={(list) => void deleteLearnFiles(list)}
                    contentOverride={showFlow ? (
                      <GenerationFlow
                        state={review.state}
                        figureMap={figureMap}
                        onExit={exitLive}
                        onStop={review.state.stoppable ? () => setStopConfirm(true) : undefined}
                      />
                    ) : undefined}
                  />
                ) : (
                  <QuizPane
                    courseId={course.id}
                    courseName={snapshot.name}
                    sub={quizSub}
                    onSubChange={changeQuizSub}
                    focus={quizFocus}
                  />
                )}
              </div>
            ))}
            {tabs.length === 0 ? (
              snapshot.chapters.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center gap-4 px-6">
                  {reviewBusy ? (
                    <div className="w-full max-w-[560px] overflow-hidden rounded-xl border-[0.5px] border-black/10 bg-white shadow-xs">
                      <ReviewTaskBar state={review.state} onStop={() => setStopConfirm(true)} />
                      {review.state.liveArtifact ? (
                        <div className="relative">
                          <div ref={liveStickRef} className="max-h-[52vh] overflow-y-auto px-6 py-4">
                            <StreamingMarkdownView content={smoothArtifact} figureMap={figureMap} />
                          </div>
                          {!liveFollow ? (
                            <button
                              type="button"
                              onClick={liveScrollToBottom}
                              aria-label="滚动到底部"
                              className="absolute bottom-3 left-1/2 z-20 flex size-7 -translate-x-1/2 items-center justify-center rounded-full border border-neutral-200/70 bg-white text-neutral-700 shadow-sm transition-colors hover:bg-neutral-100 hover:text-neutral-900"
                            >
                              <ArrowDown size={16} />
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  ) : (
                    <>
                      <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-neutral-100 text-neutral-400">
                        <Presentation className="h-5 w-5" />
                      </span>
                      <p className="text-[13px] text-neutral-600">还没有复习文档</p>
                      <p className="max-w-[380px] text-center text-[12px] leading-relaxed text-neutral-400">
                        在左栏「课件」里点齿轮打开「课件管理」，勾选课件点「生成」，AI 会把课件内容整理成章节小节；生成过程在课件管理里直播。
                      </p>
                    </>
                  )}
                </div>
              ) : (
                <div className="flex h-full items-center justify-center text-[12px] text-neutral-400">
                  从左侧打开正文或课件
                </div>
              )
            ) : null}
          </div>
        </div>

        {/* 右栏：独立对话常驻；正文滚动只更新左栏高亮，不切换线程 */}
        {wide && snapshot.chapters.length > 0 ? (
          <>
            {/* 中栏卡在左、对话面板非卡：接缝无缝，蓝线贴中栏右边框 */}
            <PaneSash active={resizing === "chat"} onDown={startDrag("chat")} line="start" />
            <div
              ref={chatBoxRef}
              className="shrink-0 overflow-hidden transition-[width] duration-200 ease-out"
              style={chatBoxStyleOf(dragRef, chatCollapsed, chatWidth, layoutStable)}
            >
            {!chatCollapsed ? (
              <aside className="flex h-full w-full flex-col overflow-hidden rounded-xl border-[0.5px] border-black/10 bg-white shadow-xs">
                {reviewBusy ? <ReviewTaskBar state={review.state} onStop={() => setStopConfirm(true)} /> : null}
                <div className="min-h-0 flex-1">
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
                  canSend={!chat.busy && activeChapterId != null}
                  runHere={
                    chat.activeThreadId != null && (
                      chat.spectateId === chat.activeThreadId ||
                      (!chat.spectateId &&
                        (chat.runThreadRef.current === null || chat.runThreadRef.current === chat.activeThreadId))
                    )
                  }
                  scrollKey={`course-thread-${chat.activeThreadId ?? "new"}`}
                  draftKey={`learn-chat-draft:${course.id}:${chat.activeThreadId ?? "new"}`}
                  figureMap={figureMap}
                  courseware={courseware}
                  uploading={uploading}
                  onUploadPick={(files) => void uploadCourseware(files)}
                  selections={selections}
                  onRemoveSelection={removeSelection}
                  onClearSelections={clearSelections}
                  onSend={(text, quote, attachments, images) => void sendChat(text, quote, attachments, images)}
                  onResumeAsk={(answers) => {
                    if (chat.parked && chat.activeThreadId != null) void chat.resumeAsk(chat.activeThreadId, chat.parked, answers);
                  }}
                  onGateConfirm={() => {
                    if (chat.parked && chat.activeThreadId != null) void chat.confirmGate(chat.activeThreadId, chat.parked);
                  }}
                  onGateStop={() => {
                    if (chat.parked && chat.activeThreadId != null) chat.abandonGate(chat.activeThreadId, chat.parked);
                  }}
                  onStop={() => chat.stopStreaming()}
                  onOpenQuiz={(added) => openQuiz("practice", added)}
                  onEditRerun={(fromId, text, extra) => {
                    if (chat.activeThreadId != null) void chat.editRerun(chat.activeThreadId, fromId, text, extra);
                  }}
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
                </div>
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
          editorApiRef.current?.discardMemory();
          removeSessionMemory(editorMemoryKey(course.id));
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
      <ConfirmDialog
        open={overwriteAsk != null}
        title="同名课件"
        icon={<Files size={17} />}
        tone="neutral"
        description={
          <>
            <span className="-ml-[0.25em] inline-block">
              「{overwriteAsk?.files.map((f) => f.name).join("、") ?? ""}」与现有文件重名。
            </span>
            <br />
            覆盖：替换原有文件；并存：上传文件自动添加后缀。
          </>
        }
        confirmText="覆盖"
        confirmIcon={<RefreshCw size={13} />}
        confirmTone="danger"
        secondaryText="并存"
        secondaryIcon={<CopyPlus size={13} />}
        onCancel={() => setOverwriteAsk(null)}
        onSecondary={() => {
          const a = overwriteAsk;
          setOverwriteAsk(null);
          if (a) void postCourseware(a.files, false);
        }}
        onConfirm={() => {
          const a = overwriteAsk;
          setOverwriteAsk(null);
          if (a) void postCourseware(a.files, true);
        }}
      />
      <ConfirmDialog
        open={stopConfirm}
        tone="danger"
        icon={<Square size={15} strokeWidth={2.2} />}
        confirmIcon={<Square size={11} strokeWidth={2.4} />}
        title="停止生成"
        description="停止后整批不会写入，本次已经生成的内容全部丢弃；已保存的正文不受影响。"
        confirmText="停止"
        onCancel={() => setStopConfirm(false)}
        onConfirm={() => void confirmStop()}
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
