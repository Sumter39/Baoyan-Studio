"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "@/lib/toast";
import { clearDraft, loadDraft } from "@/lib/draft-store";
import { readSessionMemory, writeSessionMemory } from "@/hooks/use-scroll-memory";
import { useChatStream } from "@/hooks/use-chat-stream";
import type { SessionChip } from "@/components/chat/composer";
import { useCourseSpectate } from "@/features/courses/chat/use-course-spectate";
import type { ChatMsg, ExecEntry, ParkedState, ThoughtSeg } from "@/lib/ai/agent/types";

export type CourseChatMsg = ChatMsg & {
  id: number;
  /** 本轮引用的资料章节；会话本身不归章节所有 */
  contextChapterId: number | null;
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
  /** 本轮对话工具生成的练习题（服务端 meta.quizAdded） */
  quizAdded?: { count: number; questionIds: number[]; chapterId: number };
};
/** 独立对话线程；lastContextChapterId 仅用于打开历史时定位正文 */
export type CourseThread = { id: number; lastContextChapterId: number | null; title: string; at: string; rounds: number; attachments?: SessionChip[] };

/** 服务端快照（草稿库）的宽松形状：挂起恢复用 */
type RunSnapshot = {
  kind?: string;
  thoughtSegs?: { text: string; ms?: number }[];
  frames?: { type?: string; phase?: string; name?: string; detail?: string; at?: string }[];
  pendingAsk?: { questions?: { question?: string; options?: string[]; multiSelect?: boolean }[] };
};

type UseCourseChatParams = {
  courseId: number;
  /** 各线程的消息（页面装载） */
  initialByThread: Record<number, CourseChatMsg[]>;
  /** 课程全部线程（按最近活跃倒序，页面装载） */
  initialThreads: CourseThread[];
  /** 章节正文的 live 增量（artifact 帧直播写入）：workbench 以 overlay 呈现 */
  onChapterLive: (chapterId: number, content: string) => void;
  /** 章节正文的终值（done 收尾 / 停止轮询 / 编辑重发回退 / 恢复版本）：workbench 合并进本地快照并清 overlay */
  onChapterFinal: (chapterId: number, content: string) => void;
  /** 门禁确认前：保存并退出编辑态（workbench 实现）；返回 false 则不续跑 */
  exitEditMode: () => Promise<boolean>;
};

/**
 * 独立对话的运行引擎：线程只属于课程，正文阅读位置不参与会话切换；每轮发送时快照资料章节。
 * 思考流 / ask_user 续跑 / 编辑态门禁 / write_chapter 直改章节 / 停止 / 编辑重发。
 * 消息以 learnChatMessage 行为事实源（挂线程），收尾后从 GET /api/learn/chat?threadId= 刷新。
 */
export function useCourseChat({
  courseId,
  initialByThread,
  initialThreads,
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
  const [selectedThreadId, setSelectedThreadId] = useState<number | null>(
    () => initialThreads.find((thread) => (initialByThread[thread.id]?.length ?? 0) > 0)?.id ?? initialThreads[0]?.id ?? null,
  );
  const [selectionHydrated, setSelectionHydrated] = useState(false);
  const [pendingNew, setPendingNew] = useState(false);
  const [pendingContextChapterId, setPendingContextChapterId] = useState<number | null>(null);
  const activeThreadId = selectedThreadId;

  useEffect(() => {
    const memory = readSessionMemory<{ threadId: number | null }>(`learn-chat-selected:${courseId}`);
    if (memory && (memory.threadId == null || threads.some((thread) => thread.id === memory.threadId))) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSelectedThreadId(memory.threadId);
      setPendingNew(memory.threadId == null);
    }
    setSelectionHydrated(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courseId]);

  useEffect(() => {
    if (!selectionHydrated || (selectedThreadId != null && selectedThreadId < 0)) return;
    writeSessionMemory(`learn-chat-selected:${courseId}`, { threadId: selectedThreadId });
  }, [courseId, selectedThreadId, selectionHydrated]);

  const threadContextChapter = useCallback(
    (threadId: number | null): number | null => {
      if (threadId == null) return null;
      const list = messagesByThread[threadId];
      for (let i = (list?.length ?? 0) - 1; i >= 0; i--) {
        const chapterId = list?.[i]?.contextChapterId;
        if (chapterId != null) return chapterId;
      }
      return threads.find((thread) => thread.id === threadId)?.lastContextChapterId ?? null;
    },
    [messagesByThread, threads],
  );

  const [streaming, setStreaming] = useState(false);
  const [pendingAction, setPendingAction] = useState("");
  const [streamPhase, setStreamPhase] = useState<"thinking" | "writing" | null>(null);
  const [liveThought, setLiveThought] = useState("");
  const [liveThoughtSegs, setLiveThoughtSegs] = useState<ThoughtSeg[]>([]);
  const [liveText, setLiveText] = useState("");
  const [liveExec, setLiveExec] = useState<ExecEntry[]>([]);
  const [parked, setParked] = useState<ParkedState | null>(null);
  /** 跨窗口观战的运行线程（本窗口未发起运行、但该线程正在别处生成时进入观战态） */
  const [spectateId, setSpectateId] = useState<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  /** 本轮运行绑定的章节与线程（切会话只换显示，运行不受影响） */
  const runChapterRef = useRef<number | null>(null);
  const runThreadRef = useRef<number | null>(null);
  const pendingThreadRef = useRef<{ tempId: number; chapterId: number; title: string } | null>(null);

  /** 拉一个线程的落库消息与章节终值（DB 是唯一事实源；收尾/停止/回退都以这里的 chapterContent 为准） */
  const refreshThread = useCallback(
    async (threadId: number | null) => {
      if (threadId == null || threadId < 0) return null;
      try {
        const res = await fetch(`/api/learn/chat?threadId=${threadId}`, { cache: "no-store" });
        const j = (await res.json()) as { ok?: boolean; messages?: CourseChatMsg[]; contextChapterId?: number | null; chapterContent?: string | null; attachments?: SessionChip[] };
        if (!j.ok || !j.messages) return null;
        setMessagesByThread((cur) => ({ ...cur, [threadId]: j.messages! }));
        if (j.attachments) setAttachmentsByThread((cur) => ({ ...cur, [threadId]: j.attachments! }));
        if (j.contextChapterId != null && j.chapterContent) onChapterFinal(j.contextChapterId, j.chapterContent);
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
    onThreadId: (threadId) => {
      const pending = pendingThreadRef.current;
      if (pending && runThreadRef.current === pending.tempId) {
        setMessagesByThread((cur) => {
          const next = { ...cur };
          next[threadId] = next[pending.tempId] ?? [];
          delete next[pending.tempId];
          return next;
        });
        setAttachmentsByThread((cur) => {
          const next = { ...cur };
          next[threadId] = next[pending.tempId] ?? [];
          delete next[pending.tempId];
          return next;
        });
        setThreads((cur) => cur.some((thread) => thread.id === threadId) ? cur : [{
          id: threadId,
          lastContextChapterId: pending.chapterId,
          title: pending.title,
          at: new Date().toISOString(),
          rounds: 1,
        }, ...cur]);
        setSelectedThreadId((current) => current === pending.tempId ? threadId : current);
        runThreadRef.current = threadId;
        pendingThreadRef.current = null;
      }
    },
    onDone: () => {
      setParked(null);
      const threadId = runThreadRef.current;
      if (threadId == null) return;
      void clearDraft(`learn-run-thread:${threadId}`);
      // 收尾以 DB 终值为准（注册表 artifact 在停止轮可能只是残篇）；线程标题/时间同步刷新
      void refreshThread(threadId);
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
            await refreshThread(threadId);
            resetStreamUi();
          } catch {}
        })();
      }, 2000);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [refreshThread],
  );

  // 选中线程变化后按需补拉消息；正文滚动不触发这里
  useEffect(() => {
    if (activeThreadId == null || activeThreadId < 0) return;
    if (messagesByThread[activeThreadId] !== undefined) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refreshThread(activeThreadId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeThreadId]);

  // —— 跨窗口观战直播：只订阅当前选中的独立线程 ——
  const spectatePendingUser = useCallback(
    (chapterId: number, content: string, at: string, threadId?: number) => {
      const target = threadId ?? selectedThreadId;
      if (target == null) return;
      setMessagesByThread((cur) => {
        const list = cur[target] ?? [];
        const last = list[list.length - 1];
        if (last?.role === "user" && last.content === content) return cur;
        return { ...cur, [target]: [...list, { id: -Date.now(), role: "user", at, content, contextChapterId: chapterId }] };
      });
    },
    [selectedThreadId],
  );

  const spectateExit = useCallback(
    (chapterId: number, threadId?: number) => {
      void refreshThread(threadId ?? selectedThreadId);
      void refreshThreads();
    },
    [refreshThread, refreshThreads, selectedThreadId],
  );

  useCourseSpectate({
    threadId: activeThreadId,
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
      const contextChapterId = pendingNew ? (pendingContextChapterId ?? chapterId) : chapterId;
      const clientThreadId = opts.threadId ?? selectedThreadId ?? -Date.now();
      const serverThreadId = clientThreadId > 0 ? clientThreadId : undefined;
      if (serverThreadId == null) {
        pendingThreadRef.current = { tempId: clientThreadId, chapterId: contextChapterId, title: text.replace(/\s+/g, " ").slice(0, 24) || "新对话" };
        setSelectedThreadId(clientThreadId);
        setPendingNew(false);
      }
      runChapterRef.current = contextChapterId;
      runThreadRef.current = clientThreadId;
      const aKeys = [
        ...(opts.attachments ?? []).filter((a) => a.key || a.id != null).map((a) => ({ key: a.key ?? `m${a.id}`, name: a.name, ext: a.ext ?? "", ...(a.id != null ? { id: a.id } : {}), ...(a.size != null ? { size: a.size } : {}) })),
        ...(opts.images ?? []).map((i) => ({ key: i.key, name: i.name, ext: i.ext ?? "png", image: true as const, assetPath: i.assetPath })),
      ];
      setMessagesByThread((cur) => ({
        ...cur,
        [clientThreadId]: [
          ...(cur[clientThreadId] ?? []),
          {
            id: -Date.now(),
            role: "user",
            at: new Date().toISOString(),
            content: text,
            contextChapterId,
            ...(opts.images?.length ? { images: opts.images.map((i) => `/api/ai/asset?path=${encodeURIComponent(i.assetPath)}`) } : {}),
            ...(aKeys.length ? { aKeys } : {}),
          },
        ],
      }));
      setThreads((cur) =>
        cur.map((t) => t.id === clientThreadId ? {
          ...t,
          lastContextChapterId: contextChapterId,
          title: t.title === "新对话" && text.trim() ? text.replace(/\s+/g, " ").slice(0, 24) : t.title,
          at: new Date().toISOString(),
          rounds: t.rounds + 1,
        } : t),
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
            chapterId: contextChapterId,
            ...(serverThreadId != null ? { threadId: serverThreadId } : {}),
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
        if (pendingThreadRef.current?.tempId === clientThreadId) {
          pendingThreadRef.current = null;
          setMessagesByThread((cur) => {
            const next = { ...cur };
            delete next[clientThreadId];
            return next;
          });
          setSelectedThreadId(null);
          setPendingNew(true);
          setPendingContextChapterId(contextChapterId);
          void refreshThreads();
        }
        toast.error(e instanceof Error ? e.message : "发送失败");
      } finally {
        resetStreamUi();
      }
    },

    [streaming, parked, pendingNew, pendingContextChapterId, selectedThreadId, runRound, resetStreamUi, refreshThreads],
  );

  /** 新开对话：只切本地待开态，首条发言时由服务端创建独立线程 */
  const newThread = useCallback(
    (chapterId: number) => {
      if (spectateId !== null || streaming) return;
      setPendingNew(true);
      setPendingContextChapterId(chapterId);
      setSelectedThreadId(null);
      setParked(null);
    },
    [spectateId, streaming],
  );

  /** 删除线程（级联删消息）：删当前线程后选中最近剩余线程 */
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
      const remaining = threads.filter((t) => t.id !== thread.id);
      setThreads(remaining);
      setMessagesByThread((cur) => {
        const next = { ...cur };
        delete next[thread.id];
        return next;
      });
      setAttachmentsByThread((cur) => {
        const next = { ...cur };
        delete next[thread.id];
        return next;
      });
      if (selectedThreadId === thread.id) {
        setSelectedThreadId(remaining[0]?.id ?? null);
        setPendingNew(remaining.length === 0);
        setParked(null);
      }
    },
    [threads, selectedThreadId],
  );

  /** 打开历史对话：只切换右栏线程，正文定位由调用方按最后上下文章节执行 */
  const openThread = useCallback((thread: CourseThread) => {
    setSelectedThreadId(thread.id);
    setPendingNew(false);
    setPendingContextChapterId(null);
    setParked(null);
  }, []);

  /** ask_user 续跑：答案作为工具结果注入服务端快照，重建对话前缀后续跑同一回合（不产生用户气泡） */
  const resumeAsk = useCallback(
    async (threadId: number, p: ParkedState, answers: { question: string; answer: string }[]) => {
      if (streaming) return;
      const chapterId = threadContextChapter(threadId);
      if (chapterId == null) return;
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

    [streaming, threadContextChapter, runRound, resetStreamUi],
  );

  /** 编辑态门禁确认：先保存并退出编辑模式（成功才续跑），再以 editing=false 续跑同一回合 */
  const confirmGate = useCallback(
    async (threadId: number, p: ParkedState) => {
      if (streaming) return;
      const chapterId = threadContextChapter(threadId);
      if (chapterId == null) return;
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

    [streaming, threadContextChapter, exitEditMode, runRound, resetStreamUi],
  );

  /** 编辑重发：删该轮（含 AI 改章节的回退，服务端 DELETE）后按新文本重新发起；
   *  extra = 回填卡组装出的载荷（prevKeys/attachments/images），附件存留按差集摘除 */
  const editRerun = useCallback(
    async (
      threadId: number,
      fromId: number,
      text: string,
      extra?: { prevKeys?: string[]; attachments?: { id?: number; name: string; ext?: string; key?: string; text?: string; empty?: boolean; size?: number }[]; images?: { name: string; ext?: string; assetPath: string; key: string }[] },
    ) => {
      if (streaming || parked || !text.trim()) return;
      const source = messagesByThread[threadId]?.find((message) => message.id === fromId);
      const chapterId = source?.contextChapterId ?? threadContextChapter(threadId);
      if (chapterId == null) return;
      try {
        const res = await fetch(`/api/learn/chat?fromId=${fromId}&threadId=${threadId}`, { method: "DELETE" });
        const j = (await res.json()) as { ok?: boolean; error?: string; chapterContents?: Record<number, string> };
        if (!res.ok || !j.ok) throw new Error(j.error ?? "回退失败");
        for (const [rolledBackChapterId, content] of Object.entries(j.chapterContents ?? {})) {
          onChapterFinal(Number(rolledBackChapterId), content);
        }
        await refreshThread(threadId);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "回退失败");
        return;
      }
      await send(chapterId, text, { editing: false, threadId, ...extra });
    },

    [streaming, parked, messagesByThread, threadContextChapter, send, refreshThread, onChapterFinal],
  );

  const stopStreaming = useCallback(() => {
    const chapterId = runChapterRef.current;
    stopRun(chapterId != null ? `course:${chapterId}` : null);
  }, [stopRun]);

  /** 放弃门禁挂起：清快照与挂起态（运行早已暂停，注册表条目由 TTL/下一轮收尾） */
  const abandonGate = useCallback((threadId: number, p: ParkedState) => {
    const chapterId = threadContextChapter(threadId);
    void clearDraft(p.runKey);
    if (chapterId != null) void fetch(`/api/ai/runs?key=${encodeURIComponent(`course:${chapterId}`)}&action=stop`, { method: "POST" }).catch(() => {});
    setParked(null);
  }, [threadContextChapter]);

  /** 选中线程变化时恢复该线程的挂起快照；正文滚动不触发 */
  useEffect(() => {
    if (streaming) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setParked(null);
    if (activeThreadId == null || activeThreadId < 0) return;
    const threadId = activeThreadId;
    const runKey = `learn-run-thread:${threadId}`;
    let alive = true;
    void loadDraft<RunSnapshot>(runKey).then((d) => {
      if (!alive) return;
      const snap = d?.data;
      if (!snap) return;
      const qs = snap.pendingAsk?.questions;
      if (snap.kind === "write-gate") {
        setParked({
          kind: "write-gate",
          runKey,
          thoughtSegs: (snap.thoughtSegs ?? []).map((t) => ({ text: t.text, ms: t.ms })),
          exec: [],
        });
        return;
      }
      if (snap.kind === "ask" && qs?.length) {
        setParked({
          kind: "ask",
          runKey,
          questions: qs.map((x) => ({ question: x.question ?? "", options: x.options ?? [], multiSelect: x.multiSelect === true })),
          thoughtSegs: (snap.thoughtSegs ?? []).map((t) => ({ text: t.text, ms: t.ms })),
          exec: [],
        });
      }
    });
    return () => {
      alive = false;
    };
  }, [activeThreadId, streaming]);

  /** 附件栏摘除接口回写的最新清单同步进本地（force 摘除后用） */
  const syncAttachments = useCallback((threadId: number, chips: SessionChip[]) => {
    setAttachmentsByThread((cur) => ({ ...cur, [threadId]: chips }));
  }, []);

  const busy = streaming || parked !== null;
  return {
    threads,
    attachmentsByThread,
    syncAttachments,
    /** 当前选中的独立线程 id（null = 待开新对话） */
    activeThreadId,
    messagesByThread,
    pendingNew,
    streaming,
    pendingAction,
    streamPhase,
    liveThought,
    liveThoughtSegs,
    liveText,
    liveExec,
    parked,
    busy,
    /** 当前运行绑定的章节（流式工件写入目标） */
    runChapterRef,
    /** 当前运行绑定的独立线程（流式槽位只在该线程显示） */
    runThreadRef,
    /** 跨窗口观战的线程（非 null 时本窗口在直播别人的运行，只看不发） */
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
    refreshThread,
  };
}

export type UseCourseChatReturn = ReturnType<typeof useCourseChat>;
