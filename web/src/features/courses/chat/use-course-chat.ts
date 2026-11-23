"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "@/lib/toast";
import { clearDraft, loadDraft } from "@/lib/draft-store";
import { useChatStream } from "@/hooks/use-chat-stream";
import type { SessionChip } from "@/components/chat/composer";
import { useCourseSpectate } from "@/features/courses/chat/use-course-spectate";
import type { ChatMsg, ExecEntry, ParkedState, ThoughtSeg } from "@/lib/ai/agent/types";

export type CourseChatMsg = ChatMsg & {
  id: number;
  /** 本轮引用的会话附件标识（服务端 meta.aKeys；编辑重发据此回填附件卡与算摘除差集） */
  aKeys?: { key: string; name?: string; ext?: string; image?: boolean; assetPath?: string; id?: number; size?: number }[];
  /** 本轮 write_chapter 真实改了章节（服务端 meta.docEdit，产出卡数据源）：
   *  prev/next = 改动前后章正文（编辑重发回退用 prev）；versionId 挂版本链行，
   *  additions/deletions/words = 整篇 MD 口径的统计（与图谱行同函数同值） */
  docEdit?: {
    prev: string;
    next: string;
    versionId?: number;
    additions?: number;
    deletions?: number;
    words?: number;
  };
};
/** 历史对话线程（一章可多条；左栏「历史对话」组的行） */
export type CourseThread = { id: number; chapterId: number; title: string; at: string; rounds: number; attachments?: SessionChip[] };

/** 服务端快照（草稿库）的宽松形状：挂起恢复用 */
type RunSnapshot = {
  kind?: string;
  thoughtSegs?: { text: string; ms?: number }[];
  frames?: { type?: string; phase?: string; name?: string; detail?: string; at?: string }[];
  pendingAsk?: { questions?: { question?: string; options?: string[]; multiSelect?: boolean }[] };
};

type UseCourseChatParams = {
  courseId: number;
  /** 各线程的消息（页面装载：每章最新有线程的线程） */
  initialByThread: Record<number, CourseChatMsg[]>;
  /** 课程全部线程（按最近活跃倒序，页面装载） */
  initialThreads: CourseThread[];
  /** 各章默认活跃线程（最新有消息的线程，没有消息则最新线程） */
  initialActiveByChapter: Record<number, number>;
  /** 当前查看的章：跨窗口观战直播只对正在看的章触发 */
  viewChapterId: number | null;
  /** 章节正文的 live 增量（artifact 帧直播写入）：workbench 以 overlay 呈现 */
  onChapterLive: (chapterId: number, content: string) => void;
  /** 章节正文的终值（done 收尾 / 停止轮询 / 编辑重发回退 / 恢复版本）：workbench 合并进本地快照并清 overlay */
  onChapterFinal: (chapterId: number, content: string) => void;
  /** 门禁确认前：保存并退出编辑态（workbench 实现）；返回 false 则不续跑 */
  exitEditMode: () => Promise<boolean>;
};

/**
 * 章节辅助对话的运行引擎（writer 会话同构）：一章多条对话线程（历史对话组切换/新开/删除）、
 * 思考流 / 执行记录 / ask_user 续跑 / 编辑态门禁 / write_chapter 直改章节（直播写入左侧）/
 * 停止 / 编辑重发（删该轮 + 章节回退）。
 * 消息以 learnChatMessage 行为事实源（挂线程），收尾后从 GET /api/learn/chat?threadId= 刷新。
 */
export function useCourseChat({
  courseId,
  initialByThread,
  initialThreads,
  initialActiveByChapter,
  viewChapterId,
  onChapterLive,
  onChapterFinal,
  exitEditMode,
}: UseCourseChatParams) {
  const [threads, setThreads] = useState<CourseThread[]>(() => initialThreads);
  /** 各线程的会话附件栏（跨轮可见的存留条目；随线程 GET/refreshThread/start 帧同步） */
  const [attachmentsByThread, setAttachmentsByThread] = useState<Record<number, SessionChip[]>>(() =>
    Object.fromEntries(initialThreads.filter((t) => t.attachments?.length).map((t) => [t.id, t.attachments!])),
  );
  const [messagesByThread, setMessagesByThread] = useState<Record<number, CourseChatMsg[]>>(() => initialByThread);
  /** 各章活跃线程：默认页面下发的最新线程，左栏点历史对话切换 */
  const [activeByChapter, setActiveByChapter] = useState<Record<number, number>>(() => initialActiveByChapter);
  /** 待开新对话的章（左栏 ⊕ 点了但不建库）：不落历史列表，发送一瞬间才建线程（writer newDoc 同语义） */
  const [pendingNewByChapter, setPendingNewByChapter] = useState<Record<number, true>>({});
  const [streaming, setStreaming] = useState(false);
  const [pendingAction, setPendingAction] = useState("");
  const [streamPhase, setStreamPhase] = useState<"thinking" | "writing" | null>(null);
  const [liveThought, setLiveThought] = useState("");
  const [liveThoughtSegs, setLiveThoughtSegs] = useState<ThoughtSeg[]>([]);
  const [liveText, setLiveText] = useState("");
  const [liveExec, setLiveExec] = useState<ExecEntry[]>([]);
  const [parked, setParked] = useState<ParkedState | null>(null);
  /** 跨窗口观战的运行章（本窗口未发起运行、但该章正在别处生成时进入观战态） */
  const [spectateId, setSpectateId] = useState<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  /** 本轮运行绑定的章节与线程（流式中切章只是换显示，运行不受影响） */
  const runChapterRef = useRef<number | null>(null);
  const runThreadRef = useRef<number | null>(null);

  /** 某章的活跃线程 id（未显式切换时回落最新线程；该章处于待开新态时返回 null） */
  const activeThreadFor = useCallback(
    (chapterId: number): number | null => {
      if (pendingNewByChapter[chapterId]) return null;
      const explicit = activeByChapter[chapterId];
      if (explicit != null && threads.some((t) => t.id === explicit && t.chapterId === chapterId)) return explicit;
      const list = threads.filter((t) => t.chapterId === chapterId).sort((a, b) => b.at.localeCompare(a.at));
      return list[0]?.id ?? null;
    },
    [pendingNewByChapter, activeByChapter, threads],
  );

  /** 拉一个线程的落库消息与章节终值（DB 是唯一事实源；收尾/停止/回退都以这里的 chapterContent 为准） */
  const refreshThread = useCallback(
    async (chapterId: number, threadId: number | null) => {
      if (threadId == null) return null;
      try {
        const res = await fetch(`/api/learn/chat?chapterId=${chapterId}&threadId=${threadId}`, { cache: "no-store" });
        const j = (await res.json()) as { ok?: boolean; messages?: CourseChatMsg[]; chapterContent?: string | null; attachments?: SessionChip[] };
        if (!j.ok || !j.messages) return null;
        setMessagesByThread((cur) => ({ ...cur, [threadId]: j.messages! }));
        if (j.attachments) setAttachmentsByThread((cur) => ({ ...cur, [threadId]: j.attachments! }));
        if (j.chapterContent) onChapterFinal(chapterId, j.chapterContent);
        return j;
      } catch {
        return null;
      }
    },
    [onChapterFinal],
  );

  /** 历史对话列表（发送后标题/时间会变，收尾刷新一遍） */
  const refreshThreads = useCallback(async () => {
    try {
      const res = await fetch(`/api/learn/threads?courseId=${courseId}`, { cache: "no-store" });
      const j = (await res.json()) as { ok?: boolean; threads?: CourseThread[] };
      if (j.ok && j.threads) {
        setThreads(j.threads);
        setAttachmentsByThread((cur) => ({
          ...cur,
          ...Object.fromEntries(j.threads!.filter((t) => t.attachments).map((t) => [t.id, t.attachments!])),
        }));
      }
    } catch {}
  }, [courseId]);

  const { runRound, resetStreamUi, stopStreaming: stopRun } = useChatStream({
    endpoint: "/api/learn/chat",
    abortRef,
    setStreaming,
    setPendingAction,
    setStreamPhase,
    setLiveThought,
    setLiveThoughtSegs,
    setLiveText,
    setLiveExec,
    onArtifactDelta: (content) => {
      if (runChapterRef.current != null) onChapterLive(runChapterRef.current, content);
    },
    onArtifact: (content) => {
      if (runChapterRef.current != null) onChapterLive(runChapterRef.current, content);
    },
    onParked: (p) => setParked(p),
    // 会话附件终值（upsert/摘除/压缩后）随帧同步：附件栏刷新，移除逐条 toast
    onAttachments: (atts, notices) => {
      const tid = runThreadRef.current;
      if (tid != null) setAttachmentsByThread((cur) => ({ ...cur, [tid]: atts as SessionChip[] }));
      for (const n of notices) toast.error(n);
    },
    onDone: () => {
      setParked(null);
      const chapterId = runChapterRef.current;
      const threadId = runThreadRef.current;
      if (chapterId == null) return;
      void clearDraft(`learn-run-chapter-${chapterId}`);
      // 收尾以 DB 终值为准（注册表 artifact 在停止轮可能只是残篇）；线程标题/时间同步刷新
      void refreshThread(chapterId, threadId);
      void refreshThreads();
    },
    onClosed: () => {
      const chapterId = runChapterRef.current;
      const threadId = runThreadRef.current;
      if (chapterId != null) pollUntilTerminal(chapterId, threadId);
    },
  });

  // 连接断了但生成仍在服务端：轮询运行快照到终态，随后拉落库结果（跨窗口观战直播在 use-course-spectate）
  const pollUntilTerminal = useCallback(
    (chapterId: number, threadId: number | null) => {
      const t = window.setInterval(() => {
        void (async () => {
          try {
            const res = await fetch(`/api/ai/runs?key=${encodeURIComponent(`course:${chapterId}`)}`, { cache: "no-store" });
            const j = (await res.json()) as { active?: boolean; run?: { phase?: string } };
            if (j.active && j.run?.phase === "running") return;
            window.clearInterval(t);
            await refreshThread(chapterId, threadId);
            resetStreamUi();
          } catch {}
        })();
      }, 2000);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [refreshThread],
  );

  // 当前查看章的活跃线程：切换章/切换线程后消息不在缓存里就拉一次（DB 是事实源）
  const activeThreadId = viewChapterId != null ? activeThreadFor(viewChapterId) : null;
  useEffect(() => {
    if (activeThreadId == null || viewChapterId == null) return;
    if (messagesByThread[activeThreadId] !== undefined) return;
    const chapterId = viewChapterId;
    const threadId = activeThreadId;
    let alive = true;
    void (async () => {
      try {
        const res = await fetch(`/api/learn/chat?chapterId=${chapterId}&threadId=${threadId}`, { cache: "no-store" });
        const j = (await res.json()) as { ok?: boolean; messages?: CourseChatMsg[]; chapterContent?: string | null };
        if (!alive || !j.ok || !j.messages) return;
        setMessagesByThread((cur) => ({ ...cur, [threadId]: j.messages! }));
        if (j.chapterContent) onChapterFinal(chapterId, j.chapterContent);
      } catch {}
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeThreadId, viewChapterId]);

  // —— 跨窗口观战直播（writer use-spectate 同机制）：观战窗口只看不发 ——
  /** 观战端同步发起方的用户指令气泡（catchup.pendingUser；切到该线程再补气泡） */
  const spectatePendingUser = useCallback(
    (chapterId: number, content: string, at: string, threadId?: number) => {
      if (threadId != null) {
        setActiveByChapter((cur) => (cur[chapterId] === threadId ? cur : { ...cur, [chapterId]: threadId }));
      }
      const target = threadId ?? activeThreadFor(chapterId);
      if (target == null) return;
      setMessagesByThread((cur) => {
        const list = cur[target] ?? [];
        const last = list[list.length - 1];
        if (last?.role === "user" && last.content === content) return cur;
        return { ...cur, [target]: [...list, { id: -Date.now(), role: "user", at, content }] };
      });
    },
    [activeThreadFor],
  );

  /** 观战结束收尾：拉落库消息与章节终值（运行轮的线程；拿不到回落当前活跃线程） */
  const spectateExit = useCallback(
    (chapterId: number, threadId?: number) => {
      void refreshThread(chapterId, threadId ?? activeThreadFor(chapterId));
      void refreshThreads();
    },
    [refreshThread, refreshThreads, activeThreadFor],
  );

  useCourseSpectate({
    viewChapterId,
    streaming,
    spectateId,
    setSpectateId,
    setStreaming,
    setPendingAction,
    setStreamPhase,
    setLiveThought,
    setLiveThoughtSegs,
    setLiveText,
    setLiveExec,
    onPendingUser: spectatePendingUser,
    onChapterLive,
    onExit: spectateExit,
  });

  /** 发送前的活跃线程：没有线程先建一条（「新对话」标题由服务端在首条发言时改为指令） */
  const ensureThread = useCallback(
    async (chapterId: number): Promise<number | null> => {
      const known = activeThreadFor(chapterId);
      if (known != null) return known;
      try {
        const res = await fetch("/api/learn/threads", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chapterId }),
        });
        const j = (await res.json()) as { ok?: boolean; thread?: CourseThread };
        if (!j.ok || !j.thread) throw new Error("新对话创建失败");
        const t = j.thread;
        setPendingNewByChapter((cur) => {
          if (!cur[chapterId]) return cur;
          const next = { ...cur };
          delete next[chapterId];
          return next;
        });
        setThreads((cur) => [t, ...cur]);
        setActiveByChapter((cur) => ({ ...cur, [chapterId]: t.id }));
        setMessagesByThread((cur) => ({ ...cur, [t.id]: [] }));
        return t.id;
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "新对话创建失败");
        return null;
      }
    },
    [activeThreadFor],
  );

  const send = useCallback(
    async (
      chapterId: number,
      text: string,
      opts: {
        editing: boolean;
        quote?: string | null;
        /** 课件卡：key 是会话附件条目标识 */
        attachments?: { id?: number; name: string; ext?: string; key?: string; text?: string; empty?: boolean; size?: number }[];
        /** 本轮贴图（chat-tmp 资产）：随请求带给模型；气泡缩略图走 asset GET URL */
        images?: { name: string; ext?: string; assetPath: string; key: string }[];
        /** 编辑重发：被剔除轮引用过的附件 key（服务端按差集 refs--） */
        prevKeys?: string[];
        threadId?: number;
      },
    ) => {
      // 纯图/纯附件轮次放开：有文字或有卡都能发
      if (streaming || parked || (!text.trim() && !opts.attachments?.length && !opts.images?.length)) return;
      const threadId = opts.threadId ?? (await ensureThread(chapterId));
      if (threadId == null) return;
      runChapterRef.current = chapterId;
      runThreadRef.current = threadId;
      const aKeys = [
        ...(opts.attachments ?? []).filter((a) => a.key || a.id != null).map((a) => ({ key: a.key ?? `m${a.id}`, name: a.name, ext: a.ext ?? "", ...(a.id != null ? { id: a.id } : {}), ...(a.size != null ? { size: a.size } : {}) })),
        ...(opts.images ?? []).map((i) => ({ key: i.key, name: i.name, ext: i.ext ?? "png", image: true as const, assetPath: i.assetPath })),
      ];
      setMessagesByThread((cur) => ({
        ...cur,
        [threadId]: [
          ...(cur[threadId] ?? []),
          {
            id: -Date.now(),
            role: "user",
            at: new Date().toISOString(),
            content: text,
            ...(opts.images?.length ? { images: opts.images.map((i) => `/api/ai/asset?path=${encodeURIComponent(i.assetPath)}`) } : {}),
            ...(aKeys.length ? { aKeys } : {}),
          },
        ],
      }));
      // 「新对话」首条发言：标题乐观改为指令（服务端落库时会正式改，收尾再刷新）
      setThreads((cur) =>
        cur.map((t) => (t.id === threadId && t.title === "新对话" ? { ...t, title: text.replace(/\s+/g, " ").slice(0, 24), at: new Date().toISOString(), rounds: t.rounds + 1 } : t)),
      );
      setStreaming(true);
      setPendingAction("回答");
      setLiveThought("");
      setLiveThoughtSegs([]);
      setLiveText("");
      setLiveExec([]);
      try {
        await runRound(
          {
            chapterId,
            threadId,
            message: text,
            editing: opts.editing,
            quote: opts.quote ?? undefined,
            attachments: opts.attachments?.length ? opts.attachments : undefined,
            images: opts.images?.length ? opts.images : undefined,
            ...(opts.prevKeys?.length ? { prevKeys: opts.prevKeys } : {}),
          },
          { execLocal: [], segsPrefix: [] },
        );
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "发送失败");
      } finally {
        resetStreamUi();
      }
    },

    [streaming, parked, runRound, resetStreamUi, ensureThread],
  );

  /** 新开对话（左栏 ⊕）：本地切到待开新态，不建库不落历史；发送一瞬间 ensureThread 才建线程（writer newDoc 同语义） */
  const newThread = useCallback(
    (chapterId: number) => {
      if (spectateId !== null) return; // 观战中不允许开新对话（等生成结束自动退出观战）
      setPendingNewByChapter((cur) => (cur[chapterId] ? cur : { ...cur, [chapterId]: true }));
      setActiveByChapter((cur) => {
        if (cur[chapterId] == null) return cur;
        const next = { ...cur };
        delete next[chapterId];
        return next;
      });
    },
    [spectateId],
  );

  /** 删除线程（级联删消息）：删的是活跃线程就切回该章剩余的最新线程 */
  const deleteThread = useCallback(
    async (thread: CourseThread) => {
      try {
        const res = await fetch(`/api/learn/threads?id=${thread.id}`, { method: "DELETE" });
        const j = (await res.json()) as { ok?: boolean };
        if (!res.ok || !j.ok) throw new Error("删除失败");
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "删除失败");
        return;
      }
      setThreads((cur) => cur.filter((t) => t.id !== thread.id));
      setMessagesByThread((cur) => {
        const next = { ...cur };
        delete next[thread.id];
        return next;
      });
      if (activeByChapter[thread.chapterId] === thread.id) {
        setActiveByChapter((cur) => {
          const next = { ...cur };
          delete next[thread.chapterId];
          return next;
        });
      }
    },
    [activeByChapter],
  );

  /** 切换历史对话（左栏点行）：设为该章活跃线程并退出待开新态；消息缺失由 activeThreadId effect 补拉 */
  const openThread = useCallback((thread: CourseThread) => {
    setPendingNewByChapter((cur) => {
      if (!cur[thread.chapterId]) return cur;
      const next = { ...cur };
      delete next[thread.chapterId];
      return next;
    });
    setActiveByChapter((cur) => ({ ...cur, [thread.chapterId]: thread.id }));
  }, []);

  /** ask_user 续跑：答案作为工具结果注入服务端快照，重建对话前缀后续跑同一回合（不产生用户气泡） */
  const resumeAsk = useCallback(
    async (chapterId: number, p: ParkedState, answers: { question: string; answer: string }[]) => {
      if (streaming) return;
      const threadId = activeThreadFor(chapterId);
      if (threadId == null) return;
      const execLocal: ExecEntry[] = (p.exec ?? []).flatMap((e) => {
        if (e.kind !== "ask") return [e];
        return (p.questions ?? []).map((q) => ({
          kind: "ask" as const,
          label: "意图澄清",
          detail: q.question,
          out: `已回答：${answers.find((x) => x.question === q.question)?.answer || "（未回答）"}`,
          tone: "ask" as const,
          at: e.at,
        }));
      });
      runChapterRef.current = chapterId;
      runThreadRef.current = threadId;
      setParked(null);
      setStreaming(true);
      setPendingAction("回答");
      setLiveThought("");
      setLiveThoughtSegs(p.thoughtSegs);
      setLiveText("");
      setLiveExec([...execLocal]);
      try {
        await runRound(
          { chapterId, threadId, resume: { runKey: p.runKey, answer: answers.map((a, i) => `${i + 1}. ${a.question}\n答：${a.answer || "（未回答）"}`).join("\n") } },
          { execLocal, segsPrefix: p.thoughtSegs },
        );
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "续跑失败");
      } finally {
        resetStreamUi();
      }
    },

    [streaming, activeThreadFor, runRound, resetStreamUi],
  );

  /** 编辑态门禁确认：先保存并退出编辑模式（成功才续跑），再以 editing=false 续跑同一回合 */
  const confirmGate = useCallback(
    async (chapterId: number, p: ParkedState) => {
      if (streaming) return;
      const threadId = activeThreadFor(chapterId);
      if (threadId == null) return;
      const ok = await exitEditMode();
      if (!ok) return;
      runChapterRef.current = chapterId;
      runThreadRef.current = threadId;
      setParked(null);
      setStreaming(true);
      setPendingAction("写入章节");
      setLiveThought("");
      setLiveThoughtSegs(p.thoughtSegs);
      setLiveText("");
      setLiveExec(p.exec ?? []);
      try {
        await runRound({ chapterId, threadId, resume: { runKey: p.runKey } }, { execLocal: p.exec ?? [], segsPrefix: p.thoughtSegs });
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "续写失败");
      } finally {
        resetStreamUi();
      }
    },

    [streaming, activeThreadFor, exitEditMode, runRound, resetStreamUi],
  );

  /** 编辑重发：删该轮（含 AI 改章节的回退，服务端 DELETE）后按新文本重新发起；
   *  extra = 回填卡组装出的载荷（prevKeys/attachments/images），附件存留按差集摘除 */
  const editRerun = useCallback(
    async (
      chapterId: number,
      fromId: number,
      text: string,
      extra?: { prevKeys?: string[]; attachments?: { id?: number; name: string; ext?: string; key?: string; text?: string; empty?: boolean; size?: number }[]; images?: { name: string; ext?: string; assetPath: string; key: string }[] },
    ) => {
      if (streaming || parked || !text.trim()) return;
      const threadId = activeThreadFor(chapterId);
      if (threadId == null) return;
      try {
        const res = await fetch(`/api/learn/chat?chapterId=${chapterId}&fromId=${fromId}&threadId=${threadId}`, { method: "DELETE" });
        const j = (await res.json()) as { ok?: boolean; error?: string; chapterContent?: string | null };
        if (!res.ok || !j.ok) throw new Error(j.error ?? "回退失败");
        if (j.chapterContent) onChapterFinal(chapterId, j.chapterContent);
        await refreshThread(chapterId, threadId);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "回退失败");
        return;
      }
      await send(chapterId, text, { editing: false, threadId, ...extra });
    },

    [streaming, parked, activeThreadFor, send, refreshThread, onChapterFinal],
  );

  const stopStreaming = useCallback(() => {
    const chapterId = runChapterRef.current;
    stopRun(chapterId != null ? `course:${chapterId}` : null);
  }, [stopRun]);

  /** 放弃门禁挂起：清快照与挂起态（运行早已暂停，注册表条目由 TTL/下一轮收尾） */
  const abandonGate = useCallback((chapterId: number, p: ParkedState) => {
    void clearDraft(p.runKey);
    void fetch(`/api/ai/runs?key=${encodeURIComponent(`course:${chapterId}`)}&action=stop`, { method: "POST" }).catch(() => {});
    setParked(null);
  }, []);

  /** 换章/挂载时恢复挂起快照（ask_user 待答 / 门禁确认）；流式中不恢复（运行中的挂起属运行章） */
  const restoreParked = useCallback(
    (chapterId: number) => {
      if (streaming) return;
      setParked(null);
      void loadDraft<RunSnapshot>(`learn-run-chapter-${chapterId}`).then((d) => {
        const snap = d?.data;
        if (!snap) return;
        const qs = snap.pendingAsk?.questions;
        if (snap.kind === "write-gate") {
          setParked({
            kind: "write-gate",
            runKey: `learn-run-chapter-${chapterId}`,
            thoughtSegs: (snap.thoughtSegs ?? []).map((t) => ({ text: t.text, ms: t.ms })),
            exec: [],
          });
          return;
        }
        if (snap.kind === "ask" && qs?.length) {
          setParked({
            kind: "ask",
            runKey: `learn-run-chapter-${chapterId}`,
            questions: qs.map((x) => ({ question: x.question ?? "", options: x.options ?? [], multiSelect: x.multiSelect === true })),
            thoughtSegs: (snap.thoughtSegs ?? []).map((t) => ({ text: t.text, ms: t.ms })),
            exec: [],
          });
        }
      });
    },
    [streaming],
  );

  /** 附件栏摘除接口回写的最新清单同步进本地（force 摘除后用） */
  const syncAttachments = useCallback((threadId: number, chips: SessionChip[]) => {
    setAttachmentsByThread((cur) => ({ ...cur, [threadId]: chips }));
  }, []);

  const busy = streaming || parked !== null;
  return {
    threads,
    attachmentsByThread,
    syncAttachments,
    /** 当前查看章的活跃线程 id（null = 该章还没有线程，发送时自动新建） */
    activeThreadId,
    messagesByThread,
    activeThreadFor,
    streaming,
    pendingAction,
    streamPhase,
    liveThought,
    liveThoughtSegs,
    liveText,
    liveExec,
    parked,
    busy,
    /** 当前运行绑定的章节（流式槽位只在该章显示） */
    runChapterRef,
    /** 跨窗口观战的章（非 null 时本窗口在直播别人的运行，只看不发） */
    spectateId,
    send,
    newThread,
    openThread,
    deleteThread,
    resumeAsk,
    confirmGate,
    abandonGate,
    editRerun,
    stopStreaming,
    restoreParked,
    refreshThread,
  };
}

export type UseCourseChatReturn = ReturnType<typeof useCourseChat>;
