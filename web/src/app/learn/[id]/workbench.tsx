"use client";

import { usePathname, useRouter } from "next/navigation";
import {
  BookOpen,
  FileText,
  MessagesSquare,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightOpen,
  Plus,
  Presentation,
  RefreshCw,
  Waypoints,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import { IconBookFlip, IconMsgs } from "@/components/icons";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { usePaneLayout, SESSIONS_W } from "@/hooks/use-pane-layout";
import type { DemoAttempt, DemoCourse, DemoFileKind, MasteryState } from "../demo-data";
import { findPoint, flatPoints, wrongQuestions } from "../demo-data";
import { UploadOverlay } from "../learn-upload";
import { CardPane } from "./scenes/card";
import { HomeScene } from "./scenes/home";
import { QaScene } from "./scenes/qa";
import { QuizPane, type QuizMode } from "./scenes/quiz";
import { ReviewPane } from "./scenes/review";
import { Reader } from "./reader";

export type SceneKey = "home" | "card" | "review" | "quiz" | "qa";

/** 阅读器最小宽 420 + 拖拽条 6：中区宽度按比例算出后不得越过这条硬预留 */
const READER_RESERVE = 426;

const SCENES: { key: SceneKey; label: string }[] = [
  { key: "home", label: "主页" },
  { key: "card", label: "知识卡" },
  { key: "review", label: "复习" },
  { key: "quiz", label: "自测" },
  { key: "qa", label: "问答" },
];

const SCENE_LABEL = Object.fromEntries(SCENES.map((s) => [s.key, s.label])) as Record<SceneKey, string>;

function isEditable(t: EventTarget | null) {
  const el = t as HTMLElement | null;
  return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
}

/** 栏间拖拽条（statement 编辑器同款交互：hover 出线，拖拽中高亮） */
function Sash({
  active,
  onDown,
}: {
  active: boolean;
  onDown: (e: React.PointerEvent<HTMLDivElement>) => void;
}) {
  return (
    <div
      onPointerDown={onDown}
      className={cn(
        "group relative w-1.5 shrink-0 cursor-col-resize select-none",
        active && "bg-neutral-200/70",
      )}
    >
      <div className="mx-auto h-full w-px bg-transparent transition-colors duration-200 group-hover:bg-neutral-300" />
    </div>
  );
}

function FileIcon({ kind }: { kind: DemoFileKind }) {
  return kind === "pptx" ? (
    <Presentation className="h-3.5 w-3.5 shrink-0" />
  ) : (
    <FileText className="h-3.5 w-3.5 shrink-0" />
  );
}

/**
 * 课程工作台：AI 文书同款三栏契约 —— 左栏场景导航（可拖可收）+ 中区场景工作区（比例持久化）+
 * 右栏课件阅读器（flex-1 吃剩余宽，可整体收起）。?scene= 深链与栏 2 同源，ls 记忆场景（沿用 learn-tab key）。
 */
export function Workbench({
  course,
  initialScene,
  initialPoint,
  initialQuizMode,
}: {
  course: DemoCourse;
  initialScene?: SceneKey;
  initialPoint?: string;
  initialQuizMode?: QuizMode;
}) {
  const first = course.chapters[0].sections[0].points[0];
  const start = (initialPoint && findPoint(course, initialPoint)) || null;
  const router = useRouter();
  const pathname = usePathname();

  // 三栏宽度：中区占比与 statement 同契约（占左栏以外灵活区），右栏阅读器吃剩余；
  // learn 中区是工作区（卡片/路径），默认占比比对话流的 0.42 放宽到 0.55
  const [readerOpen, setReaderOpen] = useState(false);
  const [wide, setWide] = useState(true);
  const readerActive = readerOpen && wide;
  const { sessionsWidth, sessionsCollapsed, setSessionsCollapsed, chatWidth, resizing, snapAnim, dragRef, workbenchRef, sessionsBoxRef, chatBoxRef, startDrag } = usePaneLayout(
    "learn-workbench-layout",
    0.55,
    readerActive ? READER_RESERVE : 0,
  );

  // <lg 视口阅读器不渲染（宽度假预留会让中区白窄一条），宽屏恢复
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const on = () => setWide(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);

  const [scene, setScene] = useState<SceneKey>(initialScene ?? "home");
  const [pointId, setPointId] = useState(start?.point.id ?? first.id);
  const [quizMode, setQuizMode] = useState<QuizMode>(initialQuizMode ?? "points");
  const [focusQuestionId, setFocusQuestionId] = useState<string | null>(null);
  const [attempts, setAttempts] = useState<DemoAttempt[]>(course.attempts);
  const [extraNotes, setExtraNotes] = useState<Record<string, string[]>>({});
  const [masteryEdits, setMasteryEdits] = useState<Record<string, MasteryState>>({});
  /** 复习/自测聚焦的知识点（阅读器跟随）；null 回落当前知识卡 */
  const [focusSourceId, setFocusSourceId] = useState<string | null>(null);
  /** 阅读器状态：文件 / 页码 / 高亮知识点 */
  const [readerFile, setReaderFile] = useState(course.files[0].name);
  const [readerPage, setReaderPage] = useState(1);
  const [readerPointId, setReaderPointId] = useState<string | null>(null);
  /** 阅读器划词「转入问答」带入的引用 */
  const [qaPrefill, setQaPrefill] = useState("");
  const [uploadOpen, setUploadOpen] = useState(false);

  // 栏 2 的功能入口改的是 ?scene=，props 变化时在渲染期同步场景（不额外跑一轮 effect）
  const [syncedScene, setSyncedScene] = useState(initialScene);
  if (initialScene !== syncedScene) {
    setSyncedScene(initialScene);
    if (initialScene) setScene(initialScene);
  }
  // 裸 URL 挂载：补写默认场景进 URL，栏 2 选中态与顶栏标题同源
  useEffect(() => {
    if (!initialScene) router.replace(`${pathname}?scene=home`, { scroll: false });
  }, [initialScene, pathname, router]);

  // 场景位置记忆：无深链参数时恢复上次场景（URL 深链优先；沿用 learn-tab key）
  useEffect(() => {
    if (initialScene) return;
    const saved = localStorage.getItem("learn-tab");
    if (saved && SCENES.some((s) => s.key === saved) && saved !== "home") {
      setScene(saved as SceneKey);
      router.replace(`${pathname}?scene=${saved}`, { scroll: false });
    }
    // 仅挂载时跑一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const flat = useMemo(() => flatPoints(course), [course]);
  const masteryMap = useMemo(() => {
    const map: Record<string, MasteryState> = {};
    for (const { point } of flat) map[point.id] = masteryEdits[point.id] ?? point.mastery;
    return map;
  }, [flat, masteryEdits]);
  const masteredCount = Object.values(masteryMap).filter((m) => m === "mastered").length;
  const masteredPercent = Math.round((masteredCount / flat.length) * 100);
  const wrongCount = wrongQuestions(course.questions, attempts).length;

  const index = Math.max(0, flat.findIndex((x) => x.point.id === pointId));
  const current = flat[index];
  const prev = flat[index - 1];
  const next = flat[index + 1];
  const sourceId = (scene === "review" || scene === "quiz") && focusSourceId ? focusSourceId : pointId;
  const readerFileObj =
    course.files.find((f) => f.name === readerFile) ?? course.files[0];

  // 主页 hero：第一个未掌握知识点
  const nextTarget = useMemo(() => {
    const hit = flat.find((x) => (masteryMap[x.point.id] ?? x.point.mastery) !== "mastered") ?? flat[0];
    return {
      pointId: hit.point.id,
      pointTitle: hit.point.title,
      chapterTitle: hit.chapter.title,
      mastered: masteredCount,
      total: flat.length,
    };
  }, [flat, masteryMap, masteredCount]);

  // 离开复习/自测时清掉跟随焦点；切到知识卡时阅读器高亮回到当前卡
  useEffect(() => {
    if (scene === "review" || scene === "quiz") return;
    setFocusSourceId(null);
    if (scene === "card" && readerOpen) setReaderPointId(pointId);
  }, [scene]); // eslint-disable-line react-hooks/exhaustive-deps

  function syncUrl(s: SceneKey, extra = "") {
    router.replace(`${pathname}?scene=${s}${extra}`, { scroll: false });
    localStorage.setItem("learn-tab", s);
  }

  function goScene(s: SceneKey) {
    setScene(s);
    syncUrl(s, s === "quiz" && quizMode === "wrong" ? "&mode=wrong" : "");
  }

  function jumpReaderTo(pointId: string) {
    const hit = findPoint(course, pointId);
    if (!hit) return;
    setReaderFile(hit.point.source.file);
    setReaderPage(hit.point.source.page);
    setReaderPointId(pointId);
  }

  function openPoint(id: string) {
    const hit = findPoint(course, id);
    if (!hit) return;
    setPointId(id);
    setScene("card");
    syncUrl("card", `&point=${id}`);
    if (readerOpen) jumpReaderTo(id);
  }

  function focusPoint(id: string) {
    const hit = findPoint(course, id);
    if (!hit) return;
    setPointId(id);
    setFocusSourceId(id);
    if (readerOpen) jumpReaderTo(id);
  }

  function openReader(file?: string, page?: number) {
    setReaderOpen(true);
    if (file) {
      setReaderFile(file);
      setReaderPage(page ?? 1);
      setReaderPointId(null);
    }
  }

  function goQuizWrong(questionId: string | null) {
    setQuizMode("wrong");
    setFocusQuestionId(questionId);
    setScene("quiz");
    syncUrl("quiz", "&mode=wrong");
  }

  function changeQuizMode(mode: QuizMode) {
    setQuizMode(mode);
    setFocusQuestionId(null);
    setScene("quiz");
    syncUrl("quiz", mode === "wrong" ? "&mode=wrong" : "");
  }

  function recordAttempt(questionId: string, correct: boolean) {
    setAttempts((old) => [...old, { questionId, correct, when: "刚刚" }]);
  }

  function saveNote(pid: string, text: string) {
    setExtraNotes((old) => ({ ...old, [pid]: [...(old[pid] ?? []), text] }));
  }

  function toggleMastered(id: string) {
    const point = flat.find((x) => x.point.id === id)?.point;
    if (!point) return;
    setMasteryEdits((old) => {
      const effective = old[id] ?? point.mastery;
      const nextEdits = { ...old };
      if (effective === "mastered") {
        // 撤销手动标记 → 回到数据原始状态
        if (point.mastery === "mastered") delete nextEdits[id];
        else nextEdits[id] = point.mastery;
      } else {
        nextEdits[id] = "mastered";
      }
      return nextEdits;
    });
  }

  // 知识卡场景键盘翻卡：← / →
  useEffect(() => {
    if (scene !== "card") return;
    const onKey = (e: KeyboardEvent) => {
      if (isEditable(e.target) || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
      e.preventDefault();
      if (e.key === "ArrowLeft" && prev) openPoint(prev.point.id);
      if (e.key === "ArrowRight" && next) openPoint(next.point.id);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  /** 左栏场景条目计数 */
  const sceneCount = (key: SceneKey) =>
    key === "home" || key === "card"
      ? flat.length
      : key === "review"
        ? course.review.length
        : key === "quiz"
          ? course.questions.length
          : course.qa.filter((m) => m.role === "user").length;

  return (
    <TooltipProvider delay={300}>
      <div ref={workbenchRef} className="flex h-full overflow-hidden">
        {/* 左区：场景导航 + 课件列表（可拖宽，越过阈值吸附收起为窄条） */}
        <div
          ref={sessionsBoxRef}
          className="shrink-0 overflow-hidden transition-[width] duration-200 ease-out"
          style={{
            width: sessionsCollapsed
              ? SESSIONS_W.collapsed
              : dragRef.current?.mode === "sessions" && dragRef.current.lastW
                ? dragRef.current.lastW
                : sessionsWidth,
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
            <RailCollapsed
              scene={scene}
              onExpand={() => setSessionsCollapsed(false)}
              onScene={goScene}
            />
          ) : (
            <RailLeft
              course={course}
              masteredCount={masteredCount}
              total={flat.length}
              masteredPercent={masteredPercent}
              scene={scene}
              sceneCount={sceneCount}
              wrongCount={wrongCount}
              readerFile={readerOpen ? readerFile : null}
              onScene={goScene}
              onCollapse={() => setSessionsCollapsed(true)}
              onOpenFile={(f) => openReader(f.name, 1)}
              onUpload={() => setUploadOpen(true)}
            />
          )}
        </div>
        <Sash active={resizing === "sessions"} onDown={startDrag("sessions")} />

        {/* 中区：场景工作区（可拖宽，比例持久化）；阅读器收起时铺满剩余 */}
        <div
          ref={chatBoxRef}
          className={cn(
            "flex min-w-0 flex-col overflow-hidden rounded-xl border-[0.5px] border-black/10 bg-white shadow-xs",
            readerActive
              ? "shrink-0 transition-[width] duration-200 ease-out"
              : "flex-1",
          )}
          style={
            readerActive
              ? {
                  width:
                    dragRef.current?.mode === "chat" && dragRef.current.lastW
                      ? dragRef.current.lastW
                      : chatWidth,
                  transitionDuration: dragRef.current?.mode === "chat" ? "0ms" : undefined,
                }
              : undefined
          }
        >
          <div className="flex h-9 shrink-0 items-center justify-between border-b border-neutral-150 px-3.5">
            <span className="text-[11px] font-medium text-neutral-400">{SCENE_LABEL[scene]}</span>
            {readerOpen ? (
              <span className="text-[10px] text-neutral-300">
                <FileText className="mr-1 inline h-3 w-3" />
                {readerFileObj.name}
              </span>
            ) : (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      aria-label="调出课件阅读器"
                      onClick={() => {
                        const hit = sourceId ? findPoint(course, sourceId) : null;
                        if (hit) {
                          setReaderOpen(true);
                          jumpReaderTo(hit.point.id);
                        } else {
                          openReader();
                        }
                      }}
                      className="inline-flex items-center rounded-md p-1.5 text-neutral-400 transition-colors duration-300 hover:bg-neutral-50 hover:text-neutral-700"
                    />
                  }
                >
                  <PanelRightOpen className="h-3.5 w-3.5" />
                </TooltipTrigger>
                <TooltipContent>调出课件阅读器</TooltipContent>
              </Tooltip>
            )}
          </div>

          <div
            className={cn(
              "min-h-0 flex-1",
              scene === "qa" ? "overflow-hidden" : "overflow-y-auto",
            )}
          >
            {scene === "home" ? (
              <HomeScene
                course={course}
                masteryMap={masteryMap}
                dueCount={course.review.length}
                wrongCount={wrongCount}
                next={nextTarget}
                activePointId={focusSourceId ?? pointId}
                onOpenPoint={openPoint}
                onReview={() => goScene("review")}
                onQuizWrong={() => goQuizWrong(null)}
              />
            ) : null}

            {scene === "card" && current ? (
              <CardPane
                point={current.point}
                sectionTitle={current.section.title}
                siblings={current.section.points.filter((p) => p.id !== current.point.id)}
                prereq={
                  current.point.prereqId
                    ? (findPoint(course, current.point.prereqId)?.point ?? null)
                    : null
                }
                extraNotes={extraNotes[current.point.id] ?? []}
                mastery={(masteryMap[current.point.id] ?? current.point.mastery) === "mastered"}
                masteryBasis={current.point.masteryBasis}
                onOpenPoint={openPoint}
                onToggleMastered={() => toggleMastered(current.point.id)}
                onPrev={prev ? () => openPoint(prev.point.id) : undefined}
                onNext={next ? () => openPoint(next.point.id) : undefined}
                prevTitle={prev?.point.title}
                nextTitle={next?.point.title}
                onAsk={() => goScene("qa")}
                onQuiz={() => changeQuizMode("points")}
              />
            ) : null}

            {scene === "review" ? (
              <ReviewPane
                course={course}
                onOpen={openPoint}
                onActive={focusPoint}
                onQuizWrong={(qid) => goQuizWrong(qid)}
              />
            ) : null}

            {scene === "quiz" ? (
              <QuizPane
                key={quizMode}
                course={course}
                mode={quizMode}
                onModeChange={changeQuizMode}
                focusQuestionId={focusQuestionId}
                attempts={attempts}
                onRecord={recordAttempt}
                onOpenPoint={openPoint}
                onActive={focusPoint}
              />
            ) : null}

            {scene === "qa" && current ? (
              <QaScene
                course={course}
                point={current.point}
                prefill={qaPrefill}
                onQuiz={() => changeQuizMode("points")}
                onCite={(id) => {
                  openPoint(id);
                  const hit = findPoint(course, id);
                  if (hit) {
                    setReaderOpen(true);
                    setReaderFile(hit.point.source.file);
                    setReaderPage(hit.point.source.page);
                    setReaderPointId(id);
                  }
                }}
                onSaveNote={saveNote}
              />
            ) : null}
          </div>
        </div>

        {/* 右区：课件阅读器（吃左栏以外的剩余宽，最小 420；可收起让中区铺满） */}
        {readerActive ? (
          <>
            <Sash active={resizing === "chat"} onDown={startDrag("chat")} />
            <aside className="flex h-full min-w-[420px] flex-1 flex-col">
              <Reader
                course={course}
                file={readerFileObj}
                page={readerPage}
                focusPointId={readerPointId}
                onFile={(name) => {
                  setReaderFile(name);
                  setReaderPage(1);
                  setReaderPointId(null);
                }}
                onPage={setReaderPage}
                onOpenPoint={openPoint}
                onAskFull={(quote) => {
                  setQaPrefill(`「${quote}」\n这段在讲什么？`);
                  goScene("qa");
                }}
                onClose={() => setReaderOpen(false)}
              />
            </aside>
          </>
        ) : null}
      </div>

      <UploadOverlay open={uploadOpen} onClose={() => setUploadOpen(false)} />
    </TooltipProvider>
  );
}

/** 左栏展开态：课程头 + 场景导航 + 课件列表 + 上传入口 */
function RailLeft({
  course,
  masteredCount,
  total,
  masteredPercent,
  scene,
  sceneCount,
  wrongCount,
  readerFile,
  onScene,
  onCollapse,
  onOpenFile,
  onUpload,
}: {
  course: DemoCourse;
  masteredCount: number;
  total: number;
  masteredPercent: number;
  scene: SceneKey;
  sceneCount: (key: SceneKey) => number;
  wrongCount: number;
  /** 当前阅读器打开的文件（高亮课件行）；null = 阅读器收起 */
  readerFile: string | null;
  onScene: (s: SceneKey) => void;
  onCollapse: () => void;
  onOpenFile: (f: DemoCourse["files"][number]) => void;
  onUpload: () => void;
}) {
  const sceneIcon = (key: SceneKey) => {
    switch (key) {
      case "home":
        return <Waypoints className="h-4 w-4" />;
      case "card":
        return <IconBookFlip className="h-4 w-4" />;
      case "review":
        return <RefreshCw className="h-3.5 w-3.5" />;
      case "quiz":
        return <IconMsgs className="h-4 w-4" />;
      case "qa":
        return <MessagesSquare className="h-4 w-4" />;
    }
  };

  return (
    <aside className="flex h-full w-full flex-col pr-1">
      {/* 课程头 */}
      <div className="flex shrink-0 items-center gap-2 px-3 pt-2.5">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-neutral-900 text-white">
          <BookOpen className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-semibold text-[#171717]">{course.name}</p>
          <p className="mt-0.5 flex items-center gap-1 text-[10px] text-neutral-400">
            掌握 {masteredCount}/{total}
          </p>
        </div>
        <Tooltip>
          <TooltipTrigger render={<button type="button" aria-label="收起" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-neutral-400 transition-colors duration-300 hover:bg-neutral-100 hover:text-neutral-700" onClick={onCollapse} />}>
            <PanelLeftClose className="h-4 w-4" />
          </TooltipTrigger>
          <TooltipContent>收起侧栏</TooltipContent>
        </Tooltip>
      </div>
      <div className="mx-3 mt-2 h-1 shrink-0 overflow-hidden rounded-full bg-neutral-150">
        <div
          className="h-full rounded-full bg-emerald-500 transition-[width] duration-500"
          style={{ width: `${masteredPercent}%` }}
        />
      </div>

      {/* 场景导航 */}
      <nav className="mt-3 shrink-0 space-y-0.5 px-2">
        {SCENES.map((s) => {
          const active = scene === s.key;
          const count = sceneCount(s.key);
          return (
            <button
              key={s.key}
              type="button"
              onClick={() => onScene(s.key)}
              className={cn(
                "flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left text-[12.5px] transition-colors duration-300",
                active
                  ? "bg-white font-medium text-[#171717] shadow-[0_1px_2px_#00000008]"
                  : "text-neutral-600 hover:bg-white/70 hover:text-neutral-900",
              )}
            >
              <span className={cn("shrink-0", active ? "text-neutral-800" : "text-neutral-400")}>
                {sceneIcon(s.key)}
              </span>
              <span className="min-w-0 flex-1 truncate">{s.label}</span>
              {s.key === "quiz" && wrongCount > 0 ? (
                <span className="rounded bg-red-50 px-1 text-[10px] text-red-500">{wrongCount}</span>
              ) : (
                <span className="shrink-0 text-[10px] tabular-nums text-neutral-400">{count}</span>
              )}
            </button>
          );
        })}
      </nav>

      {/* 课件列表 */}
      <div className="mt-4 min-h-0 flex-1 overflow-y-auto px-2">
        <p className="px-2 text-[10px] font-medium text-neutral-400">课件 · {course.files.length}</p>
        <div className="mt-1 space-y-0.5">
          {course.files.map((f) => {
            const active = readerFile === f.name;
            return (
              <button
                key={f.name}
                type="button"
                onClick={() => onOpenFile(f)}
                className={cn(
                  "group flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors duration-300",
                  active ? "bg-white text-[#171717] shadow-[0_1px_2px_#00000008]" : "text-neutral-600 hover:bg-white/70 hover:text-neutral-900",
                )}
              >
                <span className={cn("shrink-0", active ? "text-neutral-500" : "text-neutral-400")}>
                  <FileIcon kind={f.kind} />
                </span>
                <span className="min-w-0 flex-1 truncate text-[12px] leading-4">{f.name}</span>
                <span className="shrink-0 text-[10px] tabular-nums text-neutral-400">{f.pages}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 上传入口 */}
      <button
        type="button"
        onClick={onUpload}
        className="mx-2 mb-2.5 flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-dashed border-neutral-200 text-[12px] text-neutral-500 transition-all duration-300 hover:border-neutral-300 hover:bg-neutral-50 hover:text-neutral-800"
      >
        <Plus className="h-3.5 w-3.5" />
        上传课件
        <span className="flex items-center gap-1 text-[9px] text-neutral-400">
          <span className="rounded bg-white px-1 py-0.5 ring-1 ring-neutral-150">PDF</span>
          <span className="rounded bg-white px-1 py-0.5 ring-1 ring-neutral-150">PPTX</span>
        </span>
      </button>
    </aside>
  );
}

/** 左栏收起态：48px 窄条，场景图标直达 + 展开按钮（statement CollapsedRail 同款质感） */
function RailCollapsed({
  scene,
  onExpand,
  onScene,
}: {
  scene: SceneKey;
  onExpand: () => void;
  onScene: (s: SceneKey) => void;
}) {
  const iconFor = (key: SceneKey) => {
    switch (key) {
      case "home":
        return <Waypoints className="h-4 w-4" />;
      case "card":
        return <IconBookFlip className="h-4 w-4" />;
      case "review":
        return <RefreshCw className="h-3.5 w-3.5" />;
      case "quiz":
        return <IconMsgs className="h-4 w-4" />;
      case "qa":
        return <MessagesSquare className="h-4 w-4" />;
    }
  };
  return (
    <div className="flex h-full w-full flex-col items-center gap-2 py-2">
      <button
        onClick={onExpand}
        title="展开"
        className="group flex size-9 items-center justify-center rounded-xl bg-white text-neutral-400 shadow-[0_0_1px_0_rgba(0,0,0,0.2),0_2px_8px_0_rgba(0,0,0,0.06)] transition-colors hover:text-neutral-600"
      >
        <PanelLeftOpen size={16} />
      </button>
      {SCENES.map((s) => (
        <button
          key={s.key}
          type="button"
          title={s.label}
          onClick={() => onScene(s.key)}
          className={cn(
            "flex size-9 items-center justify-center rounded-xl transition-colors",
            scene === s.key
              ? "bg-white text-neutral-800 shadow-[0_0_1px_0_rgba(0,0,0,0.2),0_2px_8px_0_rgba(0,0,0,0.06)]"
              : "text-neutral-400 hover:bg-white/70 hover:text-neutral-700",
          )}
        >
          {iconFor(s.key)}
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
