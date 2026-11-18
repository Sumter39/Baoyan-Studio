import { type Dispatch, type SetStateAction } from "react";
import { toast } from "@/lib/toast";
import { clearDraft } from "@/lib/draft-store";
import { streamStatement, type StreamEnd, type ToolEvent } from "@/features/writer/statement-stream";
import { rewindDoc } from "@/lib/statement-client";
import {
  AI_TOOL_LABELS,
  defaultTitle,
  extractStreamingDoc,
  formatToolDetail,
  type Attachment,
  type ChatMsg,
  type CommitRow,
  type ExecEntry,
  type ParkedState,
  type ThoughtSeg,
} from "@/lib/statement";

type RunDeps = {
  savedIdRef: { current: number | null };
  abortRef: { current: AbortController | null };
  headRef: { current: { docId: number; commitId: number | null } | null };
  savedId: number | null;
  streaming: boolean;
  parked: ParkedState | null;
  canGenerate: boolean;
  content: string;
  messages: ChatMsg[];
  commits: CommitRow[] | null;
  scene: string;
  sceneKey: string;
  meta: { needAdvisor: boolean; needTarget: boolean };
  advisor: { name: string } | null;
  target: { school: string } | null;
  major: { majorName?: string; majorCode?: string } | null;
  advisorId: number | null;
  targetId: number | null;
  majorId: number | null;
  duration: string;
  language: string;
  role: string;
  recommender: string;
  recommenderTitle: string;
  level: string;
  title: string;
  expIds: number[];
  awdIds: number[];
  useMaterials: boolean;
  useMajorCascade: boolean;
  approved: string[];
  toolFacts: string;
  effectiveMailIds: number[];
  interviewWords: number;
  adoptDoc: (id: number) => void;
  loadDocs: (retry?: number) => void;
  loadCommits: (docId: number) => void;
  setStreaming: Dispatch<SetStateAction<boolean>>;
  setPendingAction: Dispatch<SetStateAction<string>>;
  setApproved: Dispatch<SetStateAction<string[]>>;
  setMessages: Dispatch<SetStateAction<ChatMsg[]>>;
  setParked: Dispatch<SetStateAction<ParkedState | null>>;
  setStreamPhase: Dispatch<SetStateAction<"thinking" | "writing" | null>>;
  setLiveThought: Dispatch<SetStateAction<string>>;
  setLiveThoughtSegs: Dispatch<SetStateAction<ThoughtSeg[]>>;
  setLiveText: Dispatch<SetStateAction<string>>;
  setLiveExec: Dispatch<SetStateAction<ExecEntry[]>>;
  setContent: Dispatch<SetStateAction<string>>;
  setToolFacts: Dispatch<SetStateAction<string>>;
  setSpectateId: Dispatch<SetStateAction<number | null>>;
};

export function useStatementRun(deps: RunDeps) {
  const {
    savedIdRef,
    abortRef,
    headRef,
    savedId,
    streaming,
    parked,
    canGenerate,
    content,
    messages,
    commits,
    scene,
    sceneKey,
    meta,
    advisor,
    target,
    major,
    advisorId,
    targetId,
    majorId,
    duration,
    language,
    role,
    recommender,
    recommenderTitle,
    level,
    title,
    expIds,
    awdIds,
    useMaterials,
    useMajorCascade,
    approved,
    toolFacts,
    effectiveMailIds,
    interviewWords,
    adoptDoc,
    loadDocs,
    loadCommits,
    setStreaming,
    setPendingAction,
    setApproved,
    setMessages,
    setParked,
    setStreamPhase,
    setLiveThought,
    setLiveThoughtSegs,
    setLiveText,
    setLiveExec,
    setContent,
    setToolFacts,
    setSpectateId,
  } = deps;
  // —— ZCode 式编辑重发（只允许最后一条用户消息）：保存 = 剔除该轮（其回复与后续事件行一并移除），
  //     正文回退到该轮之前（HEAD 静默回退、不记节点），再以编辑后的文本重新发起生成。
  //     generate 显式接收剔除后的对话与回退后的正文——读旧闭包 state 会把已剔除的轮次带上 ——
  const editLastAndRerun = async (idx: number, text: string) => {
    if (streaming || parked || !text.trim()) return;
    const afterIdx = idx + 1;
    const afterMsg = messages[afterIdx];
    let rewindTo: number | null = null;
    let preContent = content;
    if (afterMsg?.role === "assistant") {
      const node = (commits ?? []).find((c) => c.messageIndex === afterIdx);
      if (node) {
        preContent = node.parentId != null ? ((commits ?? []).find((c) => c.id === node.parentId)?.content ?? "") : "";
        rewindTo = node.parentId;
      } else {
        // 本轮没有产出节点（ask_user 作答后未生成、流被掐断）：没有版本可回退，HEAD 原地不动。
        // 置空会把整条历史作废成孤儿
        rewindTo = headRef.current?.commitId ?? null;
      }
    } else {
      rewindTo = headRef.current?.commitId ?? null;
    }
    const kept = messages.slice(0, idx);
    setMessages(kept);
    setContent(preContent);
    if (savedId !== null) {
      const res = await rewindDoc(savedId, rewindTo, preContent, kept);
      if (res?.ok) {
        // HEAD 静默回退后先同步 ref 再开生成：generate 的预落库读 ref，等 loadCommits 回来会晚一步
        headRef.current = { docId: savedId, commitId: rewindTo };
        void loadCommits(savedId);
      }
    }
    void generate(text, [], null, { messages: kept, content: preContent });
  };

  // —— 对话驱动生成（流式）：AI 解读用户意图后直接生成/修改；意图不清模型调用 ask_user，
  //     运行暂停在快照上（parked 帧渲染待答表单），回答后 resumeAsk 续跑同一回合 ——
  /** onTool 共享工厂：call 入列（ask_user → ask 条目；write_doc → 写入邮件条目）、result/error 回填最近同工具未决条目 */
  const makeOnTool = (execLocal: ExecEntry[]) => (ev: ToolEvent) => {
    const label = AI_TOOL_LABELS[ev.name] ?? ev.name;
    if (ev.name === "ask_user" && ev.phase === "call") {
      let q = ev.detail ?? "";
      try {
        const j = JSON.parse(ev.detail ?? "") as { questions?: { question?: string }[] };
        if (j.questions?.length) q = `${j.questions.length} 题：${j.questions.map((x) => x.question).join(" / ")}`;
      } catch {}
      execLocal.push({ kind: "ask", label, detail: q.length > 80 ? `${q.slice(0, 80)}…` : q, at: new Date().toISOString() });
    } else if (ev.phase === "call") {
      execLocal.push({ kind: "tool", label, detail: formatToolDetail(ev.detail), at: new Date().toISOString() });
    } else {
      const pending = [...execLocal].reverse().find((t) => t.kind === "tool" && t.label === label && !t.out);
      if (pending) {
        pending.out = ev.phase === "error" ? `失败 · ${ev.detail ?? "未知错误"}` : `${ev.name === "write_doc" ? "写入" : "取回"} ${ev.detail ?? 0} 字`;
        pending.tone = ev.phase === "error" ? "fail" : "ok";
      }
    }
    setLiveExec([...execLocal]);
  };

  /** 终止本轮生成：唯一通道是服务端 runs 端点（连接断开不停止生成，ZCode 语义）；
   *  本地 abort 只负责立刻掐断界面流，服务端随后按中止收尾落库（观战轮询/刷新可见） */
  const stopStreaming = () => {
    const id = savedIdRef.current;
    if (id) void fetch(`/api/statement/runs?docId=${id}&action=stop`, { method: "POST" }).catch(() => {});
    abortRef.current?.abort();
  };

  // —— 流式一轮的公共骨架（generate 新指令 / resumeAsk 问答续跑共用）：handler 构造与
  //     parked / 主动终止 / 正常完成三种收尾都在这里，两端只准备各自的请求体与前后缀 ——
  /** 一轮流式过程中的可变量（handler 闭包读写，收尾时取终值） */
  type StreamRound = {
    thought: string;
    thoughtStart: number | null;
    thoughtMs: number | null;
    chatText: string;
    docRaw: string;
    docContent: string | null;
    factsExtra: string;
    /** 服务端落库后的会话 id（新会话首轮由 done/parked 帧回传） */
    docId?: number;
    /** 显式停止（服务端已按中止收尾落库，本地补「对话已中止」事件行） */
    stopped?: boolean;
  };
  const newRound = (): StreamRound => ({
    thought: "",
    thoughtStart: null,
    thoughtMs: null,
    chatText: "",
    docRaw: "",
    docContent: null,
    factsExtra: "",
  });
  /** 本轮思考的分段终值 = 既有前缀 + 本轮一段（秒表口径对齐 ZCode：墙钟、秒级向上取整、最少 1s） */
  const roundSegs = (r: StreamRound, prefix: ThoughtSeg[]): ThoughtSeg[] =>
    r.thought.trim()
      ? [
          ...prefix,
          {
            text: r.thought,
            ms: Math.max(1000, r.thoughtMs ?? (r.thoughtStart !== null ? Date.now() - r.thoughtStart : 0)),
          },
        ]
      : prefix;
  /** 流式结束后的界面复位（成功/失败/终止共用） */
  const resetStreamUi = () => {
    abortRef.current = null;
    setStreaming(false);
    setPendingAction("");
    setStreamPhase(null);
    setLiveThought("");
    setLiveThoughtSegs([]);
    setLiveText("");
    setLiveExec([]);
  };

  /** 跑一轮流式并按结束方式收尾：parked 只挂起（收尾交给续跑），终止与正常完成都落库 */
  const runStream = async (
    body: Parameters<typeof streamStatement>[0],
    r: StreamRound,
    execLocal: ExecEntry[],
    opts: {
      /** 续跑时既有的思考分段（新指令轮 = 空前缀） */
      segsPrefix: ThoughtSeg[];
      /** 本轮开始时的正文：落库正文与 parked 回填的兜底 */
      prevContent: string;
      /** 工具快照基线（本轮开始前的 toolFacts） */
      toolFactsBase: string;
      /** parked 先落库与收尾 setMessages 用的对话前缀 */
      messages: ChatMsg[];
    },
  ): Promise<StreamEnd> => {
    const ac = new AbortController();
    abortRef.current = ac;
    const end = await streamStatement(
      body,
      {
        // 起手帧：立刻采纳服务端建好的会话 id（新会话首轮的终止/观战从此有正确目标）
        onStart: (docId) => {
          r.docId = docId;
          if (docId && docId !== savedIdRef.current) adoptDoc(docId);
        },
        onReasoning: (delta) => {
          if (r.thoughtStart === null) {
            r.thoughtStart = Date.now();
            setStreamPhase("thinking");
          }
          r.thought += delta;
          setLiveThought(r.thought);
        },
        onTool: makeOnTool(execLocal),
        onText: (delta) => {
          if (r.thoughtStart !== null && r.thoughtMs === null) {
            r.thoughtMs = Date.now() - r.thoughtStart;
            setStreamPhase("writing");
          }
          r.chatText += delta;
          setLiveText(r.chatText);
        },
        onDocDelta: (delta) => {
          r.docRaw += delta;
          setContent(extractStreamingDoc(r.docRaw));
        },
        onDoc: (content) => {
          r.docRaw = "";
          r.docContent = content;
          setContent(content);
        },
        onParked: (info) => {
          // ask_user 暂停：快照已落草稿库，本回合停在这里等回答（不产生 assistant 消息）；
          // 已写正文的服务端已在 parked 收尾落库，本地只做界面呈现
          if (info.docId && info.docId !== savedIdRef.current) adoptDoc(info.docId);
          setParked({
            runKey: info.runKey,
            questions: info.questions,
            thoughtSegs: roundSegs(r, opts.segsPrefix),
            exec: [...execLocal],
          });
          setContent(r.docContent ?? opts.prevContent);
        },
        onDone: (factsExtra, meta) => {
          // 本地同步持有快照：收尾紧随流结束，读 state 会拿到旧闭包值
          r.factsExtra = factsExtra ?? "";
          r.docId = meta?.docId;
          r.stopped = meta?.stopped === true;
        },
      },
      ac.signal,
    );
    // parked = ask_user 暂停：运行停在快照上等待回答，本回合没有产出，服务端已收尾
    if (end === "parked") return end;
    // 连接断了（页面关闭/网络断/停止端点掐了本地流）但生成仍在服务端进行：转观战模式继续看，
    // 终态由快照轮询带回（服务端落库完成后 loadCommits/loadDocs 刷新）
    if (end === "closed") {
      if (savedIdRef.current) setSpectateId(savedIdRef.current);
      return end;
    }
    // 落库已由服务端完成（ZCode：宿主拥有持久化），本地只组装界面状态并刷新版本/清单
    const stopped = r.stopped === true;
    const segs = roundSegs(r, opts.segsPrefix);
    const note = r.chatText.trim();
    const toolFactsNow = r.factsExtra ? `${opts.toolFactsBase}\n${r.factsExtra}` : opts.toolFactsBase;
    setToolFacts(toolFactsNow);
    const finalMessages: ChatMsg[] = [
      ...opts.messages,
      {
        role: "assistant",
        at: new Date().toISOString(),
        content: "",
        ...(note ? { note } : {}),
        action: "chat",
        ...(execLocal.length ? { exec: [...execLocal] } : {}),
        ...(segs.length ? { thoughtSegs: segs } : {}),
      },
      ...(stopped
        ? [{ role: "system", at: new Date().toISOString(), content: "对话已中止" } as ChatMsg]
        : []),
    ];
    setMessages(finalMessages);
    if (r.docId && r.docId !== savedIdRef.current) {
      adoptDoc(r.docId);
    } else {
      void loadDocs();
      if (savedIdRef.current) void loadCommits(savedIdRef.current);
    }
    return end;
  };

  // —— 对话驱动生成（流式）：AI 解读用户意图后直接生成/修改；意图不清模型调用 ask_user，
  //     运行暂停在快照上（parked 帧渲染待答表单），回答后 resumeAsk 续跑同一回合 ——
  const generate = async (
    instruction: string,
    attachments: Attachment[] = [],
    quote: string | null = null,
    /** 编辑重发专用：显式给定剔除后的对话与回退后的正文（旧闭包 state 会把已剔除的轮次带上） */
    base?: { messages: ChatMsg[]; content: string },
  ) => {
    if (streaming || parked || !canGenerate || !instruction.trim()) return;
    const prev = base?.content ?? content;
    setStreaming(true);
    setPendingAction("对话");
    setApproved([]);
    const baseMessages: ChatMsg[] = [
      ...(base?.messages ?? messages),
      { role: "user", at: new Date().toISOString(), content: instruction.trim() },
    ];
    setMessages(baseMessages);
    try {
      // 指令轮落库由服务端在请求入口完成（含新会话建行），客户端只管界面
      setLiveThought("");
    setLiveThoughtSegs([]);
    setLiveText("");
    const end = await runStream(
        {
          scene,
          docId: savedIdRef.current ?? undefined,
          advisorId: meta.needAdvisor ? advisorId : null,
          targetId: meta.needTarget ? targetId : null,
          wordLimit: sceneKey === "interview" ? interviewWords : undefined,
          mailIds: scene === "reply" ? effectiveMailIds : undefined,
          majorId: useMajorCascade ? majorId : undefined,
          duration,
          language,
          role: scene === "recommend" ? role : undefined,
          recommender: scene === "recommend" ? recommender.trim() || undefined : undefined,
          recommenderTitle: scene === "recommend" ? recommenderTitle.trim() || undefined : undefined,
          level: scene === "recommend" ? level : undefined,
          instruction,
          attachments,
          quote: quote ?? undefined,
          messages: base?.messages ?? messages,
          current: prev.trim() || undefined,
          // 服务端落库载荷（ZCode：宿主拥有持久化）：标题 + 勾选素材（同时进 prompt 注入）+ 锁基线参数
          title: title || defaultTitle(scene, {
            advisorName: advisor?.name,
            school: target?.school,
            majorName: major?.majorName || major?.majorCode || undefined,
            recommender: recommender || undefined,
          }),
          expIds: useMaterials ? expIds : [],
          awdIds: useMaterials ? awdIds : [],
          approved,
          toolFacts,
        },
        newRound(),
        [],
        { segsPrefix: [], prevContent: prev, toolFactsBase: toolFacts, messages: baseMessages },
      );
      if (end === "parked") return;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "生成失败");
    } finally {
      resetStreamUi();
    }
  };

  // —— ASK 续跑（ZCode 同机制）：答案作为 ask_user 工具结果注入服务端快照，重建对话前缀后续跑同一回合；
  //     不产生用户气泡；续跑产生的新思考是独立分段（ZCode：问答记录下另开思考块）；链式追问同样支持 ——
  const resumeAsk = async (p: ParkedState, answers: { question: string; answer: string }[]) => {
    if (streaming) return;
    // 一次 ask_user 调用按题拆成 N 条执行记录，答案逐题回填
    const execLocal: ExecEntry[] = p.exec.flatMap((e) => {
      if (e.kind !== "ask") return [e];
      return p.questions.map((q) => ({
        kind: "ask" as const,
        label: "意图澄清",
        detail: q.question,
        out: `已回答：${answers.find((x) => x.question === q.question)?.answer || "（未回答）"}`,
        tone: "ask" as const,
        at: e.at,
      }));
    });
    setParked(null);
    setStreaming(true);
    setPendingAction("对话");
    // 新思考渲染为独立块：既有分段挂在上文，本段从空开始流式（ZCode：问答记录下另开思考块）
    setLiveThought("");
    setLiveThoughtSegs(p.thoughtSegs);
    setLiveText("");
    // 问答记录提交即显示：不等首个工具事件（ask 条目已在 execLocal，后续 onTool 全量覆盖）
    setLiveExec([...execLocal]);
    try {
      const end = await runStream(
        {
          scene,
          docId: savedId ?? undefined,
          advisorId: meta.needAdvisor ? advisorId : null,
          targetId: meta.needTarget ? targetId : null,
          wordLimit: sceneKey === "interview" ? interviewWords : undefined,
          mailIds: scene === "reply" ? effectiveMailIds : undefined,
          majorId: useMajorCascade ? majorId : undefined,
          duration,
          language,
          role: scene === "recommend" ? role : undefined,
          recommender: scene === "recommend" ? recommender.trim() || undefined : undefined,
          recommenderTitle: scene === "recommend" ? recommenderTitle.trim() || undefined : undefined,
          level: scene === "recommend" ? level : undefined,
          // 服务端落库载荷：续跑轮的对话前缀（含原指令轮）+ 素材/锁基线参数
          messages,
          current: content.trim() || undefined,
          title: title || defaultTitle(scene, {
            advisorName: advisor?.name,
            school: target?.school,
            majorName: major?.majorName || major?.majorCode || undefined,
            recommender: recommender || undefined,
          }),
          expIds: useMaterials ? expIds : [],
          awdIds: useMaterials ? awdIds : [],
          approved,
          toolFacts,
          resume: {
            runKey: p.runKey,
            answer: answers.map((a, i) => `${i + 1}. ${a.question}\n答：${a.answer || "（未回答）"}`).join("\n"),
          },
        },
        newRound(),
        execLocal,
        { segsPrefix: p.thoughtSegs, prevContent: content, toolFactsBase: toolFacts, messages },
      );
      // 链式追问：续跑中再次 ask 时也走 parked 早退——不落库、不清快照（已被新快照覆盖）。
      // 只有正常跑完（done）才消费旧快照草稿；主动终止（closed）保留现场
      if (end === "done") void clearDraft(p.runKey);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "续跑失败");
    } finally {
      resetStreamUi();
    }
  };

  return { generate, resumeAsk, stopStreaming, editLastAndRerun };
}
