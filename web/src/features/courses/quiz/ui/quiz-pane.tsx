"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  Check,
  ChevronRight,
  CircleAlert,
  Loader2,
  MoreHorizontal,
  Play,
  RotateCcw,
  Shuffle,
  Sparkles,
  Star,
  Trash2,
  Upload,
  X,
  type LucideIcon,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { readSessionMemory, useScrollMemory, writeSessionMemory } from "@/hooks/use-scroll-memory";
import { toast } from "@/lib/toast";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Tip } from "@/components/ui/tooltip";
import { UnderlineTabs } from "./controls";
import { ChapterStrip, type ChapterCell } from "./chapter-strip";
import { GenPanel, genTypesToApi } from "./gen-panel";
import { GenTray, type GenRun } from "./gen-tray";
import { GEN_STEP_DELAY, GEN_TAIL_DELAY, genSteps, type QuizGenRequest } from "./gen-plan";
import { EditDrawer } from "./edit-drawer";
import { ImportDrawer } from "./import-drawer";
import { plainStem } from "./stem";
import { ReportView, SessionView, type SessionReport } from "./session-view";
import {
  BTN_PAPER,
  BTN_SAND_FILLED,
  DEMO_BTN,
  DEMO_ICON_BTN,
  PAPER_COUNT,
  PAPER_ICON_REWIND,
  PAPER_ICON_SHUFFLE,
  PAPER_ICON_TRASH,
  Q_STATUS,
  STATUS_ORDER,
  type QStatus,
} from "./styles";
import { CountNumber, Donut, DonutLegend, type DonutDatum } from "./viz";
import { QuizStyles } from "./quiz-styles";
import type {
  PracticeMode,
  QuizFavoriteEntry,
  QuizRow,
  QuizSessionDetail,
  QuizSummary,
  QuizWrongEntry,
} from "../types";

type Segment = "practice" | "wrong" | "fav";
/** 题库来源：AI 题库 = AI 生成的题；个人题库 = 导入 / 手动的题 */
type BankKey = "ai" | "personal";
/** 练习段两层：题库总览（横向章节条选章）→ 全部题库 */
type PracticeLevel = "overview" | "bank";

const BANK_META: Record<BankKey, { name: string; short: string; note: string }> = {
  ai: { name: "AI 题库", short: "AI", note: "跟着课程生成" },
  personal: { name: "个人题库", short: "个人", note: "自己导入的" },
};

type Bundle = {
  summary: QuizSummary;
  questions: QuizRow[];
  wrong: QuizWrongEntry[];
  favorites: QuizFavoriteEntry[];
};

type Screen = { kind: "lists" } | { kind: "session" } | { kind: "report" };

type QuizMemory = {
  bank: BankKey;
  practiceLevel: PracticeLevel;
  wrongAll: boolean;
  favAll: boolean;
  currentChapterId: number | null;
  filter: QStatus | null;
  screen: Screen;
  sessionId?: number;
  report?: SessionReport | null;
};

const SEGMENTS: { key: Segment; label: string }[] = [
  { key: "practice", label: "练习" },
  { key: "wrong", label: "错题" },
  { key: "fav", label: "收藏" },
];

const ROW_MENU_WIDTH = 160;
const ROW_MENU_GAP = 6;
const ROW_MENU_EST_HEIGHT = 112;

type RowMenuPos = {
  placement: "right" | "down" | "up";
  left: number;
  top: number | null;
  bottom: number | null;
  maxHeight: number;
};

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const json = (await res.json().catch(() => null)) as ({ ok?: boolean; error?: string } & T) | null;
  if (!res.ok || json?.ok === false) throw new Error(json?.error ?? "请求失败");
  return json as T;
}

const jsonInit = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

async function fetchBundle(courseId: number): Promise<Bundle> {
  const [summary, questions, wrong, favorites] = await Promise.all([
    request<{ summary: QuizSummary }>(`/api/learn/quiz/summary?courseId=${courseId}`),
    request<{ questions: QuizRow[] }>(`/api/learn/quiz/questions?courseId=${courseId}`),
    request<{ wrong: QuizWrongEntry[] }>(`/api/learn/quiz/wrong?courseId=${courseId}`),
    request<{ favorites: QuizFavoriteEntry[] }>(`/api/learn/quiz/favorites?courseId=${courseId}`),
  ]);
  return {
    summary: summary.summary,
    questions: questions.questions,
    wrong: wrong.wrong,
    favorites: favorites.favorites,
  };
}

function statusOf(row: QuizRow): QStatus {
  if (row.wrong?.status === "mastered") return "mastered";
  if (row.wrong && row.wrong.wrongCount > 0) return row.wrong.streak > 0 ? "doing" : "todo";
  return "untouched";
}

function Empty({ icon: Icon, text }: { icon: LucideIcon; text: string }) {
  return (
    <div className="flex flex-col items-center gap-2.5 py-16 text-center">
      <Icon size={22} strokeWidth={1.5} className="text-neutral-300" />
      <p className="text-[11.5px] text-neutral-400">{text}</p>
    </div>
  );
}

/** 行菜单独立成组件：关闭计时器等 ref 操作只留在父组件的事件回调里，渲染阶段不读取。 */
function QuizRowMenu({
  row,
  pos,
  closing,
  onClose,
  onEdit,
  onArchive,
  onDelete,
}: {
  row: QuizRow;
  pos: RowMenuPos;
  closing: boolean;
  onClose: (after?: () => void) => void;
  onEdit: (row: QuizRow) => void;
  onArchive: (row: QuizRow) => void;
  onDelete: (row: QuizRow) => void;
}) {
  const run = (action: () => void) => onClose(action);
  return createPortal(
    <>
      <div className="fixed inset-0 z-[45]" aria-hidden onClick={() => onClose()} />
      <div
        role="menu"
        className={cn(
          "fixed z-[46] rounded-2xl border-[0.5px] border-black/10 bg-white p-2 shadow-[0_12px_40px_-12px_rgba(0,0,0,0.18),0_2px_8px_rgba(0,0,0,0.06)]",
          closing ? "motion-safe:animate-[quiz-menu-out_140ms_ease-in_both]" : "motion-safe:animate-[quiz-menu-in_150ms_cubic-bezier(0.22,1,0.36,1)_both]",
        )}
        style={{
          width: ROW_MENU_WIDTH,
          left: pos.left,
          top: pos.top ?? undefined,
          bottom: pos.bottom ?? undefined,
          maxHeight: pos.maxHeight,
        }}
      >
        {([
          { label: "编辑", action: () => run(() => onEdit(row)) },
          { label: "存档", action: () => run(() => onArchive(row)) },
          { divider: true },
          { label: "删除", action: () => run(() => onDelete(row)) },
        ] as { label?: string; divider?: boolean; action?: () => void }[]).map((item) =>
          item.divider ? (
            <div key="row-menu-divider" className="mx-1 my-1 h-px bg-neutral-200/70" />
          ) : (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              onClick={() => item.action?.()}
              className={cn(
                "flex h-[34px] w-full items-center rounded-[10px] px-2.5 text-left text-[12.5px] font-medium transition-colors hover:bg-neutral-100",
                item.label === "删除" ? "text-red-600" : "text-neutral-800",
              )}
            >
              {item.label}
            </button>
          ),
        )}
      </div>
    </>,
    document.body,
  );
}

export function QuizPane({
  courseId,
  courseName,
  sub,
  onSubChange,
  focus,
}: {
  courseId: number;
  courseName: string;
  sub: Segment;
  onSubChange: (sub: Segment) => void;
  /** 对话结果卡「去练习」带来的定位：切到新题所在章，行上复用 demo 的沙色闪光 */
  focus?: { questionIds: number[]; nonce: number } | null;
}) {
  const [bundle, setBundle] = useState<Bundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [screen, setScreen] = useState<Screen>({ kind: "lists" });
  const [detail, setDetail] = useState<QuizSessionDetail | null>(null);
  const [report, setReport] = useState<SessionReport | null>(null);
  const [bank, setBank] = useState<BankKey>("ai");
  const [practiceLevel, setPracticeLevel] = useState<PracticeLevel>("overview");
  const [wrongAll, setWrongAll] = useState(false);
  const [favAll, setFavAll] = useState(false);
  const [currentChapterId, setCurrentChapterId] = useState<number | null>(null);
  const [filter, setFilter] = useState<QStatus | null>(null);
  const [heroActive, setHeroActive] = useState<string | null>(null);
  const [starPulse, setStarPulse] = useState<number | null>(null);
  /** 「去练习」/生成完成定位的新题：命中行上盖一层沙色闪光（demo quiz-new-flash 同款） */
  const [flashIds, setFlashIds] = useState<number[]>([]);
  const [editId, setEditId] = useState<number | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [genOpen, setGenOpen] = useState(false);
  const [genBusy, setGenBusy] = useState(false);
  const [genRun, setGenRun] = useState<GenRun | null>(null);
  const genRef = useRef<HTMLDivElement | null>(null);
  const [removeConfirm, setRemoveConfirm] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<QuizRow | null>(null);
  const [rowMenu, setRowMenu] = useState<number | null>(null);
  const [rowMenuClosing, setRowMenuClosing] = useState(false);
  const [rowMenuPos, setRowMenuPos] = useState<RowMenuPos | null>(null);
  const rowMenuTimer = useRef<number | null>(null);
  const rowMenuOpenedAt = useRef(0);
  const [quizHydrated, setQuizHydrated] = useState(false);
  const quizMemoryKey = `learn-quiz-position:${courseId}`;

  useEffect(() => {
    const memory = readSessionMemory<QuizMemory>(quizMemoryKey);
    let alive = true;
    const finishHydration = () => {
      if (!alive) return;
      setQuizHydrated(true);
    };
    if (memory) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (memory.bank === "ai" || memory.bank === "personal") setBank(memory.bank);
      if (memory.practiceLevel === "overview" || memory.practiceLevel === "bank") setPracticeLevel(memory.practiceLevel);
      if (typeof memory.wrongAll === "boolean") setWrongAll(memory.wrongAll);
      if (typeof memory.favAll === "boolean") setFavAll(memory.favAll);
      if (Number.isInteger(memory.currentChapterId)) setCurrentChapterId(memory.currentChapterId);
      if (memory.filter && STATUS_ORDER.includes(memory.filter)) setFilter(memory.filter);
      if (memory.report) setReport(memory.report);
      if (memory.screen?.kind === "report" && memory.report) setScreen({ kind: "report" });
      else if (memory.screen?.kind === "session" && memory.sessionId) {
        void request<{ session: QuizSessionDetail }>(`/api/learn/quiz/practice/${memory.sessionId}?courseId=${courseId}`)
          .then((res) => {
            if (!alive) return;
            setDetail(res.session);
            setScreen({ kind: "session" });
          })
          .catch(() => {
            if (alive) setScreen({ kind: "lists" });
          })
          .finally(finishHydration);
      } else {
        setScreen({ kind: "lists" });
        finishHydration();
      }
    } else finishHydration();
    return () => {
      alive = false;
    };
  }, [courseId, quizMemoryKey]);

  useEffect(() => {
    if (!quizHydrated) return;
    writeSessionMemory<QuizMemory>(quizMemoryKey, {
      bank,
      practiceLevel,
      wrongAll,
      favAll,
      currentChapterId,
      filter,
      screen,
      sessionId: detail?.id,
      report,
    });
  }, [bank, currentChapterId, detail?.id, favAll, filter, practiceLevel, quizHydrated, quizMemoryKey, report, screen, wrongAll]);

  const browseScrollRef = useScrollMemory(
    `${quizMemoryKey}:scroll:${sub}:${bank}:${practiceLevel}:${wrongAll}:${favAll}`,
    screen.kind === "lists",
    quizHydrated && !loading,
  );

  const load = useCallback(async () => {
    try {
      setBundle(await fetchBundle(courseId));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "题集加载失败");
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  /** 同课换课时重置状态：渲染期比较 prev，是 React 官方认可的重置模式 */
  const [prevCourseId, setPrevCourseId] = useState(courseId);
  if (prevCourseId !== courseId) {
    setPrevCourseId(courseId);
    setBundle(null);
    setLoading(true);
    setScreen({ kind: "lists" });
    setFilter(null);
    setDetail(null);
  }

  useEffect(() => {
    let active = true;
    void fetchBundle(courseId)
      .then((next) => {
        if (active) setBundle(next);
      })
      .catch((e: unknown) => {
        if (active) toast.error(e instanceof Error ? e.message : "题集加载失败");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [courseId]);

  // 切段照 demo：回到题库总览层、收起全部视图与筛选
  const switchSegment = (next: Segment) => {
    setPracticeLevel("overview");
    setWrongAll(false);
    setFavAll(false);
    setFilter(null);
    onSubChange(next);
  };

  const switchBank = (key: BankKey) => {
    setBank(key);
    setPracticeLevel("overview");
    setWrongAll(false);
    setFavAll(false);
    setFilter(null);
    setCurrentChapterId(null);
  };

  const starred = useMemo(() => new Set(bundle?.favorites.map((f) => f.question.id) ?? []), [bundle]);
  const questions = useMemo(() => bundle?.questions ?? [], [bundle]);
  const wrongEntries = useMemo(() => bundle?.wrong ?? [], [bundle]);
  const favEntries = useMemo(() => bundle?.favorites ?? [], [bundle]);

  /** bank 维度：AI 题库只放 AI 生成的题；个人题库放导入 / 手动的题 */
  const bankQuestions = useMemo(
    () => questions.filter((row) => (bank === "ai" ? row.source === "ai" : row.source !== "ai")),
    [questions, bank],
  );
  const bankWrongEntries = useMemo(
    () => wrongEntries.filter((entry) => (bank === "ai" ? entry.question.source === "ai" : entry.question.source !== "ai")),
    [wrongEntries, bank],
  );
  const bankFavEntries = useMemo(
    () => favEntries.filter((entry) => (bank === "ai" ? entry.question.source === "ai" : entry.question.source !== "ai")),
    [favEntries, bank],
  );
  /** 章条只列这个题库里真的有题的章，保持课程章节顺序 */
  const bankChapters = useMemo(() => {
    const ids = new Set(bankQuestions.map((row) => row.chapterId));
    return (bundle?.summary.chapters ?? []).filter((c) => ids.has(c.id));
  }, [bundle, bankQuestions]);
  const chapter = bankChapters.find((c) => c.id === currentChapterId) ?? bankChapters[0] ?? null;

  // 「去练习」/生成完成定位：数据里还没有新题时先刷新；切到所在章、清筛选后对命中行闪光
  const focusNonce = focus?.nonce ?? 0;
  const focusRef = useRef(focus);
  const loadRef = useRef(load);
  const questionsRef = useRef(questions);
  useEffect(() => {
    focusRef.current = focus;
    loadRef.current = load;
    questionsRef.current = questions;
  });
  const revealTo = useCallback((questionIds: number[], chapterId: number | null) => {
    const first = questionsRef.current.find((q) => questionIds.includes(q.id));
    setBank(first ? (first.source === "ai" ? "ai" : "personal") : "ai");
    // 生成的新题只会进练习题库：无论从哪个段发起，完成定位都切回练习，避免“看起来进了错题/收藏”
    onSubChange("practice");
    setScreen({ kind: "lists" });
    setWrongAll(false);
    setFavAll(false);
    setFilter(null);
    setPracticeLevel("overview");
    setCurrentChapterId(chapterId);
    setFlashIds(questionIds);
    setTimeout(() => setFlashIds([]), 3400);
  }, [onSubChange]);
  useEffect(() => {
    const target = focusRef.current;
    if (!target || !target.questionIds.length) return;
    let alive = true;
    void (async () => {
      if (!questionsRef.current.some((q) => target.questionIds.includes(q.id))) await loadRef.current();
      if (!alive) return;
      const first = target.questionIds
        .map((id) => questionsRef.current.find((q) => q.id === id))
        .find((q): q is QuizRow => !!q);
      revealTo(target.questionIds, first?.chapterId ?? null);
    })();
    return () => {
      alive = false;
    };
  }, [focusNonce, revealTo]);
  // 闪光行出现后等列表渲染完成再滚到章头
  useEffect(() => {
    if (!flashIds.length || screen.kind !== "lists" || loading) return;
    const timer = setTimeout(() => {
      document.getElementById("quiz-chapter-questions")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 60);
    return () => clearTimeout(timer);
  }, [flashIds, screen.kind, loading]);

  /** bank 内各状态计数（hero 环 / 图例） */
  const counts = useMemo(() => {
    const next: Record<QStatus, number> = { mastered: 0, doing: 0, todo: 0, untouched: 0 };
    for (const row of bankQuestions) next[statusOf(row)] += 1;
    return next;
  }, [bankQuestions]);

  /** 生成进行中的步骤动画：真实接口完成后 done 收成结果条 */
  useEffect(() => {
    if (!genRun || genRun.done) return;
    const total = genSteps(genRun.request).length;
    const delay = genRun.step < total - 1 ? GEN_STEP_DELAY[genRun.step] : GEN_TAIL_DELAY;
    const timer = window.setTimeout(() => {
      setGenRun((prev) => (prev && !prev.done ? { ...prev, step: Math.min(prev.step + 1, total - 1) } : prev));
    }, delay);
    return () => window.clearTimeout(timer);
  }, [genRun]);

  // 生成面板外点关闭（demo 同款 capture 监听）
  useEffect(() => {
    if (!genOpen) return;
    const onDown = (event: PointerEvent) => {
      if (genRef.current?.contains(event.target as Node)) return;
      setGenOpen(false);
    };
    window.addEventListener("pointerdown", onDown, true);
    return () => window.removeEventListener("pointerdown", onDown, true);
  }, [genOpen]);

  const closeRowMenu = (after?: () => void) => {
    if (rowMenu === null) return;
    setRowMenuClosing(true);
    if (rowMenuTimer.current) window.clearTimeout(rowMenuTimer.current);
    rowMenuTimer.current = window.setTimeout(() => {
      rowMenuTimer.current = null;
      setRowMenuClosing(false);
      setRowMenu(null);
      setRowMenuPos(null);
      after?.();
    }, 140);
  };

  const toggleRowMenu = (id: number, trigger: HTMLElement) => {
    if (rowMenu === id) {
      closeRowMenu();
      return;
    }
    if (rowMenuTimer.current) {
      window.clearTimeout(rowMenuTimer.current);
      rowMenuTimer.current = null;
    }
    const rect = trigger.getBoundingClientRect();
    const spaceRight = window.innerWidth - rect.right - ROW_MENU_GAP - 8;
    if (spaceRight >= ROW_MENU_WIDTH) {
      setRowMenuPos({
        placement: "right",
        left: rect.right + ROW_MENU_GAP,
        top: Math.min(Math.max(8, rect.top + rect.height / 2 - ROW_MENU_EST_HEIGHT / 2), window.innerHeight - ROW_MENU_EST_HEIGHT - 8),
        bottom: null,
        maxHeight: window.innerHeight - 16,
      });
    } else {
      const spaceBelow = window.innerHeight - rect.bottom - ROW_MENU_GAP - 8;
      const spaceAbove = rect.top - ROW_MENU_GAP - 8;
      const down = spaceBelow >= ROW_MENU_EST_HEIGHT || spaceBelow >= spaceAbove;
      setRowMenuPos({
        placement: down ? "down" : "up",
        left: Math.min(Math.max(8, rect.right - ROW_MENU_WIDTH), Math.max(8, window.innerWidth - ROW_MENU_WIDTH - 8)),
        top: down ? rect.bottom + ROW_MENU_GAP : null,
        bottom: down ? null : window.innerHeight - rect.top + ROW_MENU_GAP,
        maxHeight: Math.max(96, down ? spaceBelow : spaceAbove),
      });
    }
    setRowMenuClosing(false);
    rowMenuOpenedAt.current = Date.now();
    setRowMenu(id);
  };

  useEffect(() => {
    if (rowMenu === null) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeRowMenu();
    };
    const dismiss = () => {
      if (Date.now() - rowMenuOpenedAt.current < 160) return;
      closeRowMenu();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", dismiss, true);
    window.addEventListener("resize", dismiss);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", dismiss, true);
      window.removeEventListener("resize", dismiss);
    };
  });

  const toggleStar = async (id: number) => {
    const on = starred.has(id);
    setStarPulse(id);
    window.setTimeout(() => setStarPulse((v) => (v === id ? null : v)), 460);
    try {
      if (on) {
        await request(`/api/learn/quiz/favorites?courseId=${courseId}&questionId=${id}`, { method: "DELETE" });
      } else {
        await request("/api/learn/quiz/favorites", jsonInit("POST", { courseId, questionId: id }));
      }
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "收藏失败");
    }
  };

  const setWrongMark = async (questionId: number, status: "active" | "mastered") => {
    try {
      await request(`/api/learn/quiz/wrong/${questionId}`, jsonInit("PATCH", { courseId, status }));
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "操作失败");
    }
  };

  const removeMastered = async () => {
    const targets = bankWrongEntries.filter((entry) => entry.status === "mastered");
    try {
      for (const entry of targets) {
        await request(`/api/learn/quiz/wrong/${entry.question.id}`, jsonInit("PATCH", { courseId, status: "ignored" }));
      }
      toast.success(`已去除 ${targets.length} 道已掌握题`);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "操作失败");
    }
  };

  const startPractice = async (mode: PracticeMode, questionIds?: number[], chapterId?: number | null) => {
    try {
      const res = await request<{ session: QuizSessionDetail }>(
        "/api/learn/quiz/practice",
        jsonInit("POST", { courseId, mode, questionIds, chapterId, count: 10 }),
      );
      setDetail(res.session);
      setReport(null);
      setScreen({ kind: "session" });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "开始练习失败");
    }
  };

  const resumeSession = async (sessionId: number) => {
    try {
      const res = await request<{ session: QuizSessionDetail }>(`/api/learn/quiz/practice/${sessionId}?courseId=${courseId}`);
      setDetail(res.session);
      setReport(null);
      setScreen({ kind: "session" });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "恢复练习失败");
    }
  };

  const archiveRow = async (row: QuizRow) => {
    try {
      await request(`/api/learn/quiz/questions/${row.id}?courseId=${courseId}`, { method: "DELETE" });
      toast.success("题目已存档");
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "存档失败");
    }
  };

  const deleteRow = async (row: QuizRow) => {
    setDeleteTarget(null);
    try {
      await request(`/api/learn/quiz/questions/${row.id}?courseId=${courseId}&hard=1`, { method: "DELETE" });
      toast.success("题目已删除");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "删除失败");
      return;
    }
    await load();
  };

  const submitGen = async (plan: QuizGenRequest) => {
    setGenOpen(false);
    setGenRun({ request: plan, step: 0, done: false });
    setGenBusy(true);
    try {
      const res = await request<{ added: number; skipped: number; questionIds: number[]; chapterTitle: string }>(
        "/api/learn/quiz/generate",
        jsonInit("POST", {
          courseId,
          chapterId: plan.chapterId,
          count: plan.count,
          types: genTypesToApi(plan.types),
          difficulty: plan.difficulty,
        }),
      );
      setGenRun((prev) =>
        prev
          ? {
              ...prev,
              done: true,
              result: {
                added: res.added,
                skipped: res.skipped,
                chapterTitle: res.chapterTitle,
                questionIds: res.questionIds,
              },
            }
          : prev,
      );
      void load();
    } catch (e) {
      setGenRun(null);
      toast.error(e instanceof Error ? e.message : "生成失败");
    } finally {
      setGenBusy(false);
    }
  };

  const groupRows = (rows: QuizRow[]) => {
    const order = bundle?.summary.chapters.map((c) => c.title) ?? [];
    const groups = new Map<string, QuizRow[]>();
    for (const row of rows) {
      const key = row.chapterTitle || "未分章";
      const list = groups.get(key) ?? [];
      list.push(row);
      groups.set(key, list);
    }
    return [...groups.entries()].sort(([a], [b]) => {
      const ai = a === "未分章" ? 999 : order.indexOf(a);
      const bi = b === "未分章" ? 999 : order.indexOf(b);
      return (ai === -1 ? 998 : ai) - (bi === -1 ? 998 : bi);
    });
  };

  const renderRows = (rows: QuizRow[], kind: Segment) =>
    rows.map((row, i) => {
      const status = statusOf(row);
      const isFav = starred.has(row.id);
      const entry = wrongEntries.find((e) => e.question.id === row.id);
      const mastered = entry?.status === "mastered";
      const stubborn = (entry?.wrongCount ?? 0) >= 5;
      const flashIndex = kind === "practice" ? flashIds.indexOf(row.id) : -1;
      return (
        <div
          key={row.id}
          style={{ animationDelay: `${Math.min(i, 10) * 24}ms` }}
          className="group relative isolate flex h-12 items-center gap-3 border-b border-neutral-200 px-2 transition-colors duration-200 last:border-b-0 hover:bg-neutral-50 motion-safe:animate-[quiz-enter_200ms_cubic-bezier(0.22,1,0.36,1)_both]"
        >
          {flashIndex !== -1 && (
            <span
              aria-hidden
              style={{ animationDelay: `${Math.min(flashIndex, 8) * 70}ms` }}
              className="pointer-events-none absolute inset-0 -z-10 bg-[#f6f1e7] shadow-[inset_2px_0_0_#b08850] motion-safe:animate-[quiz-new-flash_2400ms_cubic-bezier(0.22,1,0.36,1)_both]"
            />
          )}
          {kind === "wrong" ? (
            <button
              type="button"
              aria-pressed={mastered}
              aria-label={mastered ? `标记为待重练：${plainStem(row.stem)}` : `标记为已掌握：${plainStem(row.stem)}`}
              onClick={() => void setWrongMark(row.id, mastered ? "active" : "mastered")}
              className={cn(
                "relative z-20 flex h-5 w-5 shrink-0 items-center justify-center transition-transform duration-200 hover:scale-110 active:scale-95",
                mastered ? "text-emerald-500" : "text-[#e0685c]",
              )}
            >
              {mastered ? <Check size={14} strokeWidth={2.8} /> : <X size={14} strokeWidth={2.8} />}
            </button>
          ) : (
            <span className="relative flex h-4 w-4 shrink-0 items-center justify-center">
              <i
                className={cn(
                  "absolute h-1.5 w-1.5 rounded-full transition-[opacity,background-color] duration-200 group-hover:opacity-0",
                  Q_STATUS[status].dot,
                )}
              />
              <Play
                size={10}
                className="absolute text-neutral-700 opacity-0 transition-opacity duration-200 group-hover:animate-[quiz-nudge-in_180ms_cubic-bezier(0.22,1,0.36,1)] group-hover:opacity-100"
              />
            </span>
          )}
          <span className="min-w-0 flex-1 truncate text-[13px] text-neutral-800">{plainStem(row.stem)}</span>
          {stubborn && kind === "wrong" && !mastered && <span className="shrink-0 text-[9.5px] text-red-500">顽固</span>}
          {kind === "wrong" && (
            <span className="quiz-serif w-7 shrink-0 text-right text-[10.5px] tabular-nums text-[#e0685c]">×{entry?.wrongCount ?? 0}</span>
          )}
          <button
            type="button"
            className="relative z-20 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-neutral-300 transition-[color,background-color,transform,scale] duration-200 hover:scale-110 hover:bg-neutral-100 hover:text-amber-500 active:scale-90"
            aria-label={isFav ? "取消收藏" : "收藏"}
            onClick={() => void toggleStar(row.id)}
          >
            <Star
              size={13}
              className={cn(
                "transition-colors duration-200",
                isFav && "fill-amber-500 text-amber-500",
                starPulse === row.id && "motion-safe:animate-[quiz-star-pop_420ms_cubic-bezier(0.34,1.56,0.64,1)]",
              )}
            />
          </button>
          <button
            type="button"
            className="relative z-20 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-neutral-300 transition-colors hover:bg-neutral-100 hover:text-neutral-700"
            aria-label="更多操作"
            aria-haspopup="menu"
            aria-expanded={rowMenu === row.id}
            onClick={(event) => toggleRowMenu(row.id, event.currentTarget)}
          >
            <MoreHorizontal size={14} />
          </button>
          <button
            type="button"
            className="absolute inset-0 z-10 cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-neutral-300"
            aria-label={`练习这道题：${plainStem(row.stem)}`}
            onClick={() => void startPractice("single", [row.id])}
          />
        </div>
      );
    });

  const visibleRows = (rows: QuizRow[]) => (filter ? rows.filter((row) => statusOf(row) === filter) : rows);

  /** 章节条 cells：分母跟随当前段——练习=题库总数，错题=该章错题数，收藏=该章收藏数；分子为段内计数 */
  const chapterCells = (): ChapterCell[] =>
    bankChapters.map((c) => {
      const list = bankQuestions.filter((row) => row.chapterId === c.id);
      if (sub === "wrong") {
        const mastered = filter === "mastered";
        const wrongRows = list.filter((row) => {
          const entry = bankWrongEntries.find((e) => e.question.id === row.id);
          return !!entry && entry.status !== "ignored";
        });
        const value = filter
          ? wrongRows.filter((row) => {
              const entry = bankWrongEntries.find((e) => e.question.id === row.id);
              return entry?.status === (mastered ? "mastered" : "active");
            }).length
          : wrongRows.length;
        return {
          id: c.id,
          title: c.title,
          value,
          total: wrongRows.length,
          pct: wrongRows.length ? value / wrongRows.length : 0,
          color: mastered ? "#10b981" : "#e0685c",
        };
      }
      if (sub === "fav") {
        const favRows = list.filter((row) => starred.has(row.id));
        return {
          id: c.id,
          title: c.title,
          value: favRows.length,
          total: favRows.length,
          pct: favRows.length ? 1 : 0,
          color: "#b08850",
        };
      }
      const done = list.filter((row) => statusOf(row) === "mastered").length;
      return {
        id: c.id,
        title: c.title,
        value: done,
        total: list.length,
        pct: list.length ? done / list.length : 0,
        color: "#b08850",
      };
    });

  const heroFor = (segment: Segment) => {
    const favCounts: Record<QStatus, number> = { mastered: 0, doing: 0, todo: 0, untouched: 0 };
    for (const entry of bankFavEntries) favCounts[statusOf(entry.question)] += 1;
    const activeWrong = bankWrongEntries.filter((e) => e.status === "active").length;
    const masteredWrong = bankWrongEntries.filter((e) => e.status === "mastered").length;
    const favMastered = favCounts.mastered;

    const items: DonutDatum[] =
      segment === "wrong"
        ? [
            { key: "todo", label: "待重练", value: activeWrong, color: Q_STATUS.todo.chart },
            { key: "mastered", label: "已掌握", value: masteredWrong, color: Q_STATUS.mastered.chart },
          ]
        : STATUS_ORDER.map((key) => ({
            key,
            label: Q_STATUS[key].label,
            value: segment === "practice" ? counts[key] : favCounts[key],
            color: Q_STATUS[key].chart,
          }));

    const eyebrow = segment === "practice" ? "全库" : segment === "wrong" ? "错题" : "收藏";
    /** 收藏就是「练过的题放进一个文件夹」，标题与指标跟练习一致，只有范围不同。 */
    const title = segment === "wrong" ? "重练清单" : courseName;
    const big = segment === "practice" ? counts.mastered : segment === "wrong" ? activeWrong : favMastered;
    const total = segment === "wrong" ? null : segment === "practice" ? bankQuestions.length : bankFavEntries.length;
    const unit = segment === "wrong" ? "待重练" : "已掌握";
    const unfinished = bundle?.summary.unfinished ?? null;
    const heroResume = unfinished && unfinished.mode !== "chapter" && unfinished.answered > 0 ? unfinished : null;

    return (
      <section className="rounded-xl border-[0.5px] border-[#e8ddc9] bg-[#f6f1e7] px-6 py-6">
        <div className="flex flex-col gap-7 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <p className="text-[10.5px] tracking-[0.12em] text-[#8a6a3f]">{eyebrow}</p>
            <p className="quiz-serif mt-1 text-[15px] leading-5 text-[#4a3d2b]">{title}</p>
            <div className="mt-3 flex items-baseline gap-1">
              <CountNumber value={big} className="quiz-serif text-[52px] font-normal leading-none tracking-[-0.02em] text-neutral-900" />
              {total !== null && <span className="quiz-serif text-[19px] leading-none text-[#c3b5a0]">/{total}</span>}
              <span className="ml-2 text-[11.5px] text-[#7a6a53]">{unit}</span>
            </div>
            <div className="mt-5 flex flex-wrap items-center gap-1.5">
              {segment === "practice" && (
                <>
                  <button type="button" className={BTN_PAPER} disabled={!bankQuestions.length} onClick={() => void startPractice("random")}>
                    <Shuffle size={14} strokeWidth={1.8} className={PAPER_ICON_SHUFFLE} />
                    <span className="inline-flex items-baseline gap-1">
                      随机练习<span className={PAPER_COUNT}>{bankQuestions.length}</span>题
                    </span>
                  </button>
                  {heroResume && (
                    <button type="button" className={BTN_SAND_FILLED} onClick={() => void resumeSession(heroResume.id)}>
                      <Play size={11} className="fill-[#b08850] text-[#b08850]" />
                      续答
                      <span className="mx-0.5 h-3 w-px bg-[#ddcbaa]" />
                      <span className="quiz-serif text-[11.5px] tabular-nums text-[#8a6a3c]">
                        {heroResume.answered}/{heroResume.total}
                      </span>
                    </button>
                  )}
                </>
              )}
              {segment === "wrong" && (
                <>
                  <button type="button" className={BTN_PAPER} disabled={!activeWrong} onClick={() => void startPractice("wrong")}>
                    <RotateCcw size={14} strokeWidth={1.8} className={PAPER_ICON_REWIND} />
                    <span className="inline-flex items-baseline gap-1">
                      重练<span className={PAPER_COUNT}>{activeWrong}</span>题
                    </span>
                  </button>
                  <Tip label="一键将所有已掌握的题目从错题中移出">
                    <button
                      type="button"
                      disabled={!masteredWrong}
                      aria-label={`去除已掌握 ${masteredWrong} 题`}
                      className={BTN_PAPER}
                      onClick={() => setRemoveConfirm(true)}
                    >
                      <Trash2 size={14} strokeWidth={1.8} className={PAPER_ICON_TRASH} />
                      <span className="inline-flex items-baseline gap-1">
                        去除已掌握<span className={PAPER_COUNT}>{masteredWrong}</span>题
                      </span>
                    </button>
                  </Tip>
                </>
              )}
              {segment === "fav" && (
                <button
                  type="button"
                  className={BTN_PAPER}
                  disabled={!bankFavEntries.length}
                  onClick={() => void startPractice("fav", bankFavEntries.map((e) => e.question.id))}
                >
                  <Shuffle size={14} strokeWidth={1.8} className={PAPER_ICON_SHUFFLE} />
                  <span className="inline-flex items-baseline gap-1">
                    随机练习<span className={PAPER_COUNT}>{bankFavEntries.length}</span>题
                  </span>
                </button>
              )}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <Donut
              items={items}
              active={heroActive ?? filter}
              onActive={setHeroActive}
              onSelect={(key) => setFilter((prev) => (prev === key ? null : (key as QStatus)))}
              caption={segment === "practice" ? "题" : segment === "wrong" ? "错题" : "收藏"}
              surface="sand"
            />
            <DonutLegend
              items={items}
              active={heroActive ?? filter}
              selected={filter}
              onActive={setHeroActive}
              onSelect={(key) => setFilter((prev) => (prev === key ? null : (key as QStatus)))}
              surface="sand"
              className="w-[104px]"
            />
          </div>
        </div>
      </section>
    );
  };

  /** 章节区头：段名（章节）+ 右侧「全部题目/错题/收藏 N ›」入口 */
  const renderChapterHeader = (onOpenAll: () => void, allCount: number, allLabel: string) => (
    <div className="flex items-baseline gap-3">
      <h3 className="quiz-serif text-[14px] font-semibold tracking-[0.02em] text-neutral-900">章节</h3>
      <button
        type="button"
        onClick={onOpenAll}
        className="group ml-auto inline-flex items-center gap-1 text-[10.5px] text-neutral-800 transition-colors hover:text-neutral-900"
      >
        {allLabel}
        <span className="quiz-serif tabular-nums text-[#b08850]">{allCount}</span>
        <ChevronRight size={11} className="text-neutral-400 transition-transform duration-200 group-hover:translate-x-0.5" />
      </button>
    </div>
  );

  /** 返回条：全部题库 / 全部错题 / 全部收藏视图的顶部 */
  const renderBackBar = (title: string, count: number, extra?: ReactNode) => (
    <div className="flex items-center gap-3 border-b border-neutral-200 pb-3">
      <button
        type="button"
        className={DEMO_ICON_BTN}
        aria-label={`返回${title.includes("题库") ? "练习" : title}`}
        onClick={() => {
          setPracticeLevel("overview");
          setWrongAll(false);
          setFavAll(false);
        }}
      >
        <ArrowLeft size={15} />
      </button>
      <h2 className="quiz-serif text-[20px] leading-6 text-neutral-900">{title}</h2>
      <span className="quiz-serif text-[11px] tabular-nums text-[#b08850]">{count} 题</span>
      {extra}
    </div>
  );

  const renderGroups = (segment: Segment, rows: QuizRow[]) => {
    const shown = visibleRows(rows);
    if (!shown.length) {
      return <p className="py-10 text-center text-[11px] text-neutral-400">没有可以展示的题目</p>;
    }
    return groupRows(shown).map(([title, list]) => (
      <div key={title} className="mt-4 first:mt-1">
        <div className="flex items-center gap-2.5 rounded-md bg-[#faf7f0] px-3 py-2">
          <span className="text-[12px] font-medium text-neutral-800">{title}</span>
          <span className="quiz-serif ml-auto text-[10.5px] tabular-nums text-[#b08850]">{list.length}</span>
        </div>
        <div className="mt-1 px-1">{renderRows(list, segment)}</div>
      </div>
    ));
  };

  /** 练习总览：hero + 章节条 + 单章视图（demo renderPracticeChapters 同构） */
  const renderPracticeOverview = () => {
    if (!chapter) {
      return (
        <Empty
          icon={Sparkles}
          text={bank === "ai" ? "还没有题目，先让 AI 出几道" : "个人题库还是空的，先导入一些题"}
        />
      );
    }
    const list = bankQuestions.filter((row) => row.chapterId === chapter.id);
    const visible = visibleRows(list);
    const unfinished = bundle?.summary.unfinished ?? null;
    const chapterSession =
      unfinished && unfinished.mode === "chapter" && unfinished.questionIds.every((id) => list.some((row) => row.id === id))
        ? unfinished
        : null;

    return (
      <>
        {heroFor("practice")}
        <section className="mt-7">
          {renderChapterHeader(() => setPracticeLevel("bank"), bankQuestions.length, "全部题目")}
          <ChapterStrip cells={chapterCells()} current={chapter.id} onPick={(id) => setCurrentChapterId(id)} />

          <div className="mt-5">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <h2
                key={chapter.id}
                className="quiz-serif text-[19px] leading-6 text-neutral-900 motion-safe:animate-[quiz-enter_220ms_cubic-bezier(0.22,1,0.36,1)]"
              >
                {chapter.title}
              </h2>
              <div className="ml-auto flex flex-wrap items-center gap-2">
                {chapterSession && chapterSession.answered > 0 ? (
                  <>
                    <button
                      type="button"
                      className="group inline-flex h-9 items-center gap-1.5 rounded-lg border-[0.5px] border-neutral-200 bg-white px-3 text-[12px] text-neutral-600 transition-[background-color,border-color,color,transform,scale] duration-300 hover:border-neutral-300 hover:bg-neutral-50 hover:text-neutral-900 active:scale-[0.98]"
                      onClick={() => void startPractice("chapter", list.map((row) => row.id), chapter.id)}
                    >
                      <RotateCcw size={11} className="transition-transform duration-500 group-hover:-rotate-180" />
                      从头开始
                    </button>
                    <button type="button" className={BTN_SAND_FILLED} onClick={() => void resumeSession(chapterSession.id)}>
                      <Play size={11} className="fill-[#b08850] text-[#b08850]" />
                      续答
                      <span className="mx-0.5 h-3 w-px bg-[#ddcbaa]" />
                      <span className="quiz-serif text-[11.5px] tabular-nums text-[#8a6a3c]">
                        {chapterSession.answered}/{chapterSession.total}
                      </span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className={BTN_SAND_FILLED}
                    disabled={!list.length}
                    onClick={() => void startPractice("chapter", list.map((row) => row.id), chapter.id)}
                  >
                    <Play size={11} className="fill-[#b08850] text-[#b08850]" />
                    开始本章
                  </button>
                )}
              </div>
            </div>

            <div id="quiz-chapter-questions" className="mt-4 flex items-center gap-3 scroll-mt-3">
              <h3 className="quiz-serif text-[14px] font-semibold tracking-[0.02em] text-neutral-900">题目</h3>
            </div>
            <div key={`${bank}-${chapter.id}-${filter ?? "all"}`} className="mt-2 border-t border-neutral-200">
              {visible.length === 0 ? (
                <p className="py-10 text-center text-[11px] text-neutral-400">没有可以展示的题目</p>
              ) : (
                renderRows(visible, "practice")
              )}
            </div>
          </div>
        </section>
      </>
    );
  };

  /** 全部题库（第二层）：返回条 + 按章分组 */
  const renderPracticeBank = () => (
    <div className="w-full px-6 pb-10 pt-5">
      {renderBackBar(
        "题库",
        bankQuestions.length,
        filter && (
          <button
            type="button"
            onClick={() => setFilter(null)}
            aria-label={`${Q_STATUS[filter].label}筛选，点击清除`}
            className="ml-auto inline-flex h-6 items-center gap-1 rounded-md bg-neutral-100 px-2 text-[10.5px] text-neutral-600 transition-colors hover:bg-neutral-200/70 hover:text-neutral-900"
          >
            {Q_STATUS[filter].label}
            <X size={10} className="text-neutral-400" />
          </button>
        ),
      )}
      {bankQuestions.length === 0 ? (
        <Empty icon={Sparkles} text={bank === "ai" ? "还没有题目，先让 AI 出几道" : "个人题库还是空的，先导入一些题"} />
      ) : (
        <div className="mt-4">{renderGroups("practice", bankQuestions)}</div>
      )}
    </div>
  );

  /** 错题总览：hero + 章节条 + 单章错题（demo renderWrong 同构） */
  const renderWrongOverview = () => {
    const totalWrong = bankWrongEntries.filter((e) => e.status !== "ignored").length;
    const chapterEntries = chapter ? bankWrongEntries.filter((e) => e.question.chapterId === chapter.id && e.status !== "ignored") : [];
    const chapterList = visibleRows(chapterEntries.map((e) => e.question));
    const scopeIds = chapterEntries
      .filter((e) => e.status === "active")
      .slice(0, 10)
      .map((e) => e.question.id);

    return (
      <>
        {heroFor("wrong")}
        <section className="mt-7">
          {renderChapterHeader(() => setWrongAll(true), totalWrong, "全部错题")}
          <ChapterStrip cells={chapterCells()} current={chapter?.id ?? 0} onPick={(id) => setCurrentChapterId(id)} />

          {chapter && (
            <div className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-2">
              <h2
                key={chapter.id}
                className="quiz-serif text-[19px] leading-6 text-neutral-900 motion-safe:animate-[quiz-enter_220ms_cubic-bezier(0.22,1,0.36,1)]"
              >
                {chapter.title}
              </h2>
              {/* 操作区常驻占位：按钮有无都不改变这一行的高度，避免章节间切换时内容跳动 */}
              <div className="ml-auto flex min-h-9 items-center">
                {scopeIds.length > 0 && (
                  <button type="button" className={BTN_SAND_FILLED} onClick={() => void startPractice("wrong", scopeIds)}>
                    <RotateCcw size={11} className="text-[#b08850]" />
                    重练本章
                    <span className="quiz-serif text-[11.5px] tabular-nums text-[#8a6a3c]">{scopeIds.length}</span> 题
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="mt-4 flex items-center gap-3">
            <h3 className="quiz-serif text-[14px] font-semibold tracking-[0.02em] text-neutral-900">题目</h3>
          </div>

          {chapterList.length === 0 ? (
            <Empty
              icon={filter === "mastered" ? Check : CircleAlert}
              text={filter ? "没有可以展示的题目" : "这一章还没有错题"}
            />
          ) : (
            <div className="mt-2 border-t border-neutral-200">{renderRows(chapterList, "wrong")}</div>
          )}
        </section>
      </>
    );
  };

  /** 全部错题（第二层） */
  const renderWrongAll = () => {
    const totalWrong = bankWrongEntries.filter((e) => e.status !== "ignored").length;
    const masteredWrong = bankWrongEntries.filter((e) => e.status === "mastered").length;
    return (
      <div className="w-full px-6 pb-10 pt-5">
        {renderBackBar(
          "全部错题",
          totalWrong,
          <>
            {filter && (
              <button
                type="button"
                onClick={() => setFilter(null)}
                aria-label={`${Q_STATUS[filter].label}筛选，点击清除`}
                className="inline-flex h-6 items-center gap-1 rounded-md bg-neutral-100 px-2 text-[10.5px] text-neutral-600 transition-colors hover:bg-neutral-200/70 hover:text-neutral-900"
              >
                {Q_STATUS[filter].label}
                <X size={10} className="text-neutral-400" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setRemoveConfirm(true)}
              disabled={!masteredWrong}
              className="group ml-auto inline-flex h-8 items-center gap-1.5 rounded-lg border-[0.5px] border-neutral-200 bg-white px-3 text-[11px] text-neutral-600 transition-[background-color,border-color,color] duration-200 hover:border-neutral-300 hover:text-neutral-900 disabled:pointer-events-none disabled:opacity-40"
            >
              <Trash2 size={11} className={PAPER_ICON_TRASH} />
              去除已掌握
              <span className="quiz-serif tabular-nums text-[#b08850]">{masteredWrong}</span>
              题
            </button>
          </>,
        )}
        {totalWrong === 0 ? (
          <Empty icon={CircleAlert} text="答错的题会自己进来" />
        ) : (
          renderGroups("wrong", bankWrongEntries.filter((e) => e.status !== "ignored").map((e) => e.question))
        )}
      </div>
    );
  };

  /** 收藏总览：hero + 章节条 + 单章收藏（demo renderFav 同构） */
  const renderFavOverview = () => {
    const allFavs = bankFavEntries.map((e) => e.question);
    const chapterFavs = chapter ? allFavs.filter((row) => row.chapterId === chapter.id) : [];
    const chapterList = visibleRows(chapterFavs);
    const unfinished = bundle?.summary.unfinished ?? null;
    const chapterSession =
      unfinished && unfinished.mode === "fav" && unfinished.questionIds.every((id) => chapterFavs.some((row) => row.id === id))
        ? unfinished
        : null;

    return (
      <>
        {heroFor("fav")}
        <section className="mt-7">
          {renderChapterHeader(() => setFavAll(true), allFavs.length, "全部收藏")}
          <ChapterStrip cells={chapterCells()} current={chapter?.id ?? 0} onPick={(id) => setCurrentChapterId(id)} />

          {chapter && (
            <div className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-2">
              <h2
                key={chapter.id}
                className="quiz-serif text-[19px] leading-6 text-neutral-900 motion-safe:animate-[quiz-enter_220ms_cubic-bezier(0.22,1,0.36,1)]"
              >
                {chapter.title}
              </h2>
              {/* 操作区常驻占位：按钮有无都不改变这一行的高度 */}
              <div className="ml-auto flex min-h-9 items-center gap-2">
                {chapterSession && chapterSession.answered > 0 ? (
                  <>
                    <button
                      type="button"
                      className="group inline-flex h-9 items-center gap-1.5 rounded-lg border-[0.5px] border-neutral-200 bg-white px-3 text-[12px] text-neutral-600 transition-[background-color,border-color,color,transform,scale] duration-300 hover:border-neutral-300 hover:bg-neutral-50 hover:text-neutral-900 active:scale-[0.98]"
                      onClick={() => void startPractice("fav", chapterFavs.map((row) => row.id))}
                    >
                      <RotateCcw size={11} className="transition-transform duration-500 group-hover:-rotate-180" />
                      从头开始
                    </button>
                    <button type="button" className={BTN_SAND_FILLED} onClick={() => void resumeSession(chapterSession.id)}>
                      <Play size={11} className="fill-[#b08850] text-[#b08850]" />
                      续答
                      <span className="mx-0.5 h-3 w-px bg-[#ddcbaa]" />
                      <span className="quiz-serif text-[11.5px] tabular-nums text-[#8a6a3c]">
                        {chapterSession.answered}/{chapterSession.total}
                      </span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className={BTN_SAND_FILLED}
                    disabled={!chapterFavs.length}
                    onClick={() => void startPractice("fav", chapterFavs.map((row) => row.id))}
                  >
                    <Play size={11} className="fill-[#b08850] text-[#b08850]" />
                    开始本章
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="mt-4 flex items-center gap-3">
            <h3 className="quiz-serif text-[14px] font-semibold tracking-[0.02em] text-neutral-900">题目</h3>
          </div>

          {chapterList.length === 0 ? (
            <Empty
              icon={Star}
              text={filter ? "没有可以展示的题目" : allFavs.length === 0 ? "答题时点星，题会收在这里" : "这一章还没有收藏"}
            />
          ) : (
            <div className="mt-2 border-t border-neutral-200">{renderRows(chapterList, "fav")}</div>
          )}
        </section>
      </>
    );
  };

  /** 全部收藏（第二层） */
  const renderFavAll = () => {
    const allFavs = bankFavEntries.map((e) => e.question);
    return (
      <div className="w-full px-6 pb-10 pt-5">
        {renderBackBar(
          "全部收藏",
          allFavs.length,
          filter && (
            <button
              type="button"
              onClick={() => setFilter(null)}
              aria-label={`${Q_STATUS[filter].label}筛选，点击清除`}
              className="ml-auto inline-flex h-6 items-center gap-1 rounded-md bg-neutral-100 px-2 text-[10.5px] text-neutral-600 transition-colors hover:bg-neutral-200/70 hover:text-neutral-900"
            >
              {Q_STATUS[filter].label}
              <X size={10} className="text-neutral-400" />
            </button>
          ),
        )}
        {allFavs.length === 0 ? (
          <Empty icon={Star} text="答题时点星，题会收在这里" />
        ) : (
          renderGroups("fav", allFavs)
        )}
      </div>
    );
  };

  const renderLists = () => {
    if (loading) {
      return (
        <div className="flex h-full items-center justify-center">
          <Loader2 size={18} className="animate-spin text-neutral-300" />
        </div>
      );
    }
    return (
      <div className="w-full px-6 pb-10 pt-6">
        {sub === "practice"
          ? practiceLevel === "overview"
            ? renderPracticeOverview()
            : renderPracticeBank()
          : sub === "wrong"
            ? wrongAll
              ? renderWrongAll()
              : renderWrongOverview()
            : favAll
              ? renderFavAll()
              : renderFavOverview()}
      </div>
    );
  };

  const isBrowse = screen.kind === "lists";
  const menuRow = rowMenu === null
    ? null
    : bankQuestions.find((q) => q.id === rowMenu) ?? bankWrongEntries.find((e) => e.question.id === rowMenu)?.question ?? null;

  return (
    <div className="quiz-root relative h-full w-full">
      <QuizStyles />
      {screen.kind === "session" && detail ? (
        <SessionView
          courseId={courseId}
          detail={detail}
          memoryKey={`learn-quiz-session:${detail.id}`}
          starred={starred}
          onBack={() => {
            setScreen({ kind: "lists" });
            void load();
          }}
          onToggleStar={(id) => void toggleStar(id)}
          onFinished={(next) => {
            setReport(next);
            setScreen({ kind: "report" });
            void load();
          }}
        />
      ) : screen.kind === "report" && report ? (
        <ReportView
          report={report}
          onBack={() => {
            setScreen({ kind: "lists" });
            void load();
          }}
          onRetryWrong={() => void startPractice("wrong")}
        />
      ) : (
        <div ref={browseScrollRef} className="h-full overflow-y-auto bg-white [scrollbar-gutter:stable]">
          <div className="sticky top-0 z-10 border-b border-neutral-200/70 bg-white px-5 sm:px-6">
            <div className="flex h-12 w-full items-center gap-2">
              <UnderlineTabs value={sub} items={SEGMENTS} onChange={switchSegment} />
              <div className="ml-auto flex shrink-0 items-center gap-1.5">
                {/* 题库来源切换（demo 头部同款胶囊） */}
                <div className="flex items-center gap-0.5 rounded-[10px] bg-neutral-100 p-1" role="group" aria-label="题库来源">
                  {(["ai", "personal"] as BankKey[]).map((key) => {
                    const on = bank === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        aria-pressed={on}
                        onClick={() => switchBank(key)}
                        className={cn(
                          "flex h-6 items-center rounded-md px-2 text-[11px] transition-colors duration-200",
                          on
                            ? "bg-white font-medium text-neutral-900 shadow-[0_1px_0_rgb(0_0_0_/_0.16)]"
                            : "text-neutral-500 hover:text-neutral-900",
                        )}
                      >
                        <span className="sm:hidden">{BANK_META[key].short}</span>
                        <span className="hidden sm:inline">{BANK_META[key].name}</span>
                      </button>
                    );
                  })}
                </div>

                {isBrowse && (
                  bank === "ai" ? (
                    <div ref={genRef} className="relative">
                      <Tip label="生成题目">
                        <button
                          type="button"
                          className={cn(DEMO_BTN, "w-[30px] px-0")}
                          aria-label="生成题目"
                          aria-haspopup="dialog"
                          aria-expanded={genOpen}
                          onClick={() => setGenOpen((prev) => !prev)}
                        >
                          <Sparkles size={12} />
                        </button>
                      </Tip>
                      {genOpen && (
                        <GenPanel
                          chapters={bundle?.summary.chapters.map((c) => ({ id: c.id, title: c.title })) ?? []}
                          defaultChapterId={chapter?.id ?? null}
                          busy={genBusy}
                          onSubmit={(plan) => void submitGen(plan)}
                        />
                      )}
                    </div>
                  ) : (
                    <Tip label="导入题库">
                      <button
                        type="button"
                        className={cn(DEMO_BTN, "w-[30px] px-0")}
                        aria-label="导入题库"
                        onClick={() => setImportOpen(true)}
                      >
                        <Upload size={12} />
                      </button>
                    </Tip>
                  )
                )}
              </div>
            </div>
          </div>

          <div className="sticky top-12 z-10">
            {genRun && <GenTray run={genRun} onDismiss={() => setGenRun(null)} onReveal={() => {
              const result = genRun.result;
              setGenRun(null);
              if (result && result.questionIds?.length) revealTo(result.questionIds, null);
            }} />}
          </div>

          <div>{renderLists()}</div>
        </div>
      )}

      {menuRow && rowMenuPos ? (
        <QuizRowMenu
          row={menuRow}
          pos={rowMenuPos}
          closing={rowMenuClosing}
          onClose={closeRowMenu}
          onEdit={(row) => setEditId(row.id)}
          onArchive={(row) => void archiveRow(row)}
          onDelete={(row) => setDeleteTarget(row)}
        />
      ) : null}

      {editId !== null && (
        <EditDrawer
          courseId={courseId}
          questionId={editId}
          onClose={() => setEditId(null)}
          onSaved={() => {
            setEditId(null);
            void load();
          }}
        />
      )}

      {importOpen && (
        <ImportDrawer
          courseId={courseId}
          onClose={() => setImportOpen(false)}
          onImported={(count) => {
            setImportOpen(false);
            toast.success(`已导入 ${count} 道题`);
            setBank("personal");
            void load();
          }}
        />
      )}

      <ConfirmDialog
        open={removeConfirm}
        position="absolute"
        title="去除已掌握的题"
        description="已掌握的题会从错题列表移出，掌握状态保留；再答错会重新进来。"
        confirmText="去除"
        tone="danger"
        onCancel={() => setRemoveConfirm(false)}
        onConfirm={() => {
          setRemoveConfirm(false);
          void removeMastered();
        }}
      />

      <ConfirmDialog
        open={!!deleteTarget}
        position="absolute"
        title="删除这道题？"
        description="题目、作答记录、错题和收藏将一并删除，练习统计会同步更新，无法恢复。"
        confirmText="删除"
        tone="danger"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) void deleteRow(deleteTarget);
        }}
      />
    </div>
  );
}

export type { Segment };
