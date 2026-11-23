import { useRef, type Dispatch, type SetStateAction } from "react";
import { toast } from "@/lib/toast";
import { clearDraft } from "@/lib/draft-store";
import { useChatStream } from "@/hooks/use-chat-stream";
import { rewindDoc } from "@/lib/writer/client";
import { assetUrl, type ComposerHandle, type ComposerImage, type SessionChip } from "@/components/chat/composer";
import { fileUrl } from "@/components/preview/file-preview";
import {
  type ChatMsg,
  type ExecEntry,
  type ParkedState,
  type ThoughtSeg,
  type TurnKeyRef,
} from "@/lib/ai/agent/types";
import { defaultTitle, type Attachment, type CommitRow } from "@/lib/writer";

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
  /** 会话附件栏条目（upsert/摘除/压缩后的终值随 start 帧同步） */
  setSessionChips: Dispatch<SetStateAction<SessionChip[]>>;
  /** composer 实例（编辑重发回填该轮附件卡用） */
  composerRef: { current: ComposerHandle | null };
};

export function useRun(deps: RunDeps) {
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
    setSessionChips,
    composerRef,
  } = deps;
  // 一轮流式的每轮可变前缀（onDone/onParked 闭包读，generate/resumeAsk 发起前写入）
  const roundBaseRef = useRef<{ messages: ChatMsg[]; content: string; toolFacts: string }>({ messages: [], content: "", toolFacts: "" });

  const { runRound, resetStreamUi, stopStreaming: stopRun } = useChatStream({
    endpoint: "/api/statement/generate",
    abortRef,
    setStreaming,
    setPendingAction,
    setStreamPhase,
    setLiveThought,
    setLiveThoughtSegs,
    setLiveText,
    setLiveExec,
    onArtifactDelta: (c) => setContent(c),
    onArtifact: (c) => setContent(c),
    // 起手帧：立刻采纳服务端建好的会话 id（新会话首轮的终止/观战从此有正确目标）
    onSessionId: (id) => {
      if (id && id !== savedIdRef.current) adoptDoc(id);
    },
    // 会话附件终值（upsert/摘除/压缩后）随帧同步：附件栏刷新，移除逐条 toast
    onAttachments: (atts, notices) => {
      setSessionChips(atts as SessionChip[]);
      for (const n of notices) toast.error(n);
    },
    onParked: (p, _info, artifact) => {
      setParked(p);
      // 已写正文的服务端已在 parked 收尾落库，正文区回到最后已知状态
      setContent(artifact ?? roundBaseRef.current.content);
    },
    onDone: (outcome, meta2) => {
      const base = roundBaseRef.current;
      const toolFactsNow = outcome.factsExtra ? `${base.toolFacts}\n${outcome.factsExtra}` : base.toolFacts;
      setToolFacts(toolFactsNow);
      const finalMessages: ChatMsg[] = [
        ...base.messages,
        {
          role: "assistant",
          at: new Date().toISOString(),
          content: "",
          ...(outcome.note ? { note: outcome.note } : {}),
          action: "chat",
          ...(outcome.exec.length ? { exec: outcome.exec } : {}),
          ...(outcome.segs.length ? { thoughtSegs: outcome.segs } : {}),
        },
        ...(outcome.stopped
          ? [{ role: "system", at: new Date().toISOString(), content: "对话已中止" } as ChatMsg]
          : []),
      ];
      setMessages(finalMessages);
      const docId = typeof meta2.docId === "number" ? meta2.docId : undefined;
      if (docId && docId !== savedIdRef.current) {
        adoptDoc(docId);
      } else {
        void loadDocs();
        if (savedIdRef.current) void loadCommits(savedIdRef.current);
      }
    },
    // 连接断了但生成仍在服务端进行：转观战模式继续看，终态由快照轮询带回
    onClosed: () => {
      if (savedIdRef.current) setSpectateId(savedIdRef.current);
    },
  });

  const stopStreaming = () => {
    const id = savedIdRef.current;
    stopRun(id !== null ? `writer:${id}` : null);
  };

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
    // 回填该轮附件卡（引用计数的摘除差集依赖它）：卡按 aKeys 标识重建（不重跑解析，正文用会话快照），
    // 用户摘掉的卡不再回填 → 发送时服务端对差集 refs--
    const composer = composerRef.current;
    if (composer) {
      const prev = (messages[idx].aKeys ?? []) as TurnKeyRef[];
      for (const ak of prev) {
        if (ak.image) {
          composer.insertCard({
            ...(ak.id != null ? { id: ak.id } : {}),
            name: ak.name,
            ext: ak.ext,
            key: ak.key,
            ...(ak.assetPath ? { assetPath: ak.assetPath, url: assetUrl(ak.assetPath) } : ak.id != null ? { url: fileUrl(ak.id) } : {}),
          });
        } else {
          composer.insertCard({
            ...(ak.id != null ? { id: ak.id } : {}),
            name: ak.name,
            ext: ak.ext,
            key: ak.key,
            ...(ak.size != null ? { size: ak.size } : {}),
            ...(ak.id != null ? { url: fileUrl(ak.id) } : {}),
          });
        }
      }
      const cards = composer.getCards();
      const attachments: Attachment[] = cards
        .filter((c) => !c.assetPath && !c.failed)
        .map((c) => ({
          ...(c.id != null ? { id: c.id } : {}),
          name: c.name,
          ext: c.ext,
          ...(c.key ? { key: c.key } : {}),
          ...(c.text ? { text: c.text } : {}),
          ...(c.empty ? { empty: true } : {}),
        }));
      const images: ComposerImage[] = cards
        .filter((c) => c.assetPath && c.key && !c.failed)
        .map((c) => ({ name: c.name, ext: c.ext, assetPath: c.assetPath!, key: c.key! }));
      void generate(text, attachments, null, images, {
        messages: kept,
        content: preContent,
        prevKeys: prev.map((k) => k.key),
      });
    } else {
      void generate(text, [], null, [], { messages: kept, content: preContent });
    }
  };

  const buildBody = (extra: Record<string, unknown>) => ({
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
    recommender: scene === "recommend" ? (recommender.trim() || undefined) : undefined,
    recommenderTitle: scene === "recommend" ? (recommenderTitle.trim() || undefined) : undefined,
    level: scene === "recommend" ? level : undefined,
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
    ...extra,
  });

  // —— 对话驱动生成（流式）：AI 解读用户意图后直接生成/修改；意图不清模型调用 ask_user，
  //     运行暂停在快照上（parked 帧渲染待答表单），回答后 resumeAsk 续跑同一回合 ——
  const generate = async (
    instruction: string,
    attachments: Attachment[] = [],
    quote: string | null = null,
    /** 本轮贴图（chat-tmp 资产）：随请求带给模型；气泡缩略图走 asset GET URL（刷新后仍在） */
    images: ComposerImage[] = [],
    /** 编辑重发专用：显式给定剔除后的对话与回退后的正文、被剔除轮引用过的附件 key（摘除差集） */
    base?: { messages: ChatMsg[]; content: string; prevKeys?: string[] },
  ) => {
    // 纯图/纯附件轮次放开：有指令或有附件卡都能发（模型自然响应或追问）
    if (streaming || parked || !canGenerate || (!instruction.trim() && !attachments.length && !images.length)) return;
    const prev = base?.content ?? content;
    setStreaming(true);
    setPendingAction("对话");
    setApproved([]);
    // 本轮引用的会话附件标识（客户端与服务端口径一致：key 都来自端点回传）；编辑重发据此算摘除差集
    const aKeys: TurnKeyRef[] = [
      ...attachments
        .filter((a) => a.key || a.id != null)
        .map((a) => ({
          key: a.key ?? `m${a.id}`,
          name: a.name,
          ext: a.ext ?? "",
          ...(a.id != null ? { id: a.id } : {}),
          ...(a.size != null ? { size: a.size } : {}),
        })),
      ...images.map((i) => ({ key: i.key, name: i.name, ext: i.ext, image: true, assetPath: i.assetPath })),
    ];
    const baseMessages: ChatMsg[] = [
      ...(base?.messages ?? messages),
      {
        role: "user",
        at: new Date().toISOString(),
        content: instruction.trim(),
        ...(images.length ? { images: images.map((i) => assetUrl(i.assetPath)) } : {}),
        ...(aKeys.length ? { aKeys } : {}),
      },
    ];
    setMessages(baseMessages);
    roundBaseRef.current = { messages: baseMessages, content: prev, toolFacts };
    try {
      // 指令轮落库由服务端在请求入口完成（含新会话建行），客户端只管界面
      setLiveThought("");
      setLiveThoughtSegs([]);
      setLiveText("");
      const { end } = await runRound(
        buildBody({
          instruction,
          attachments,
          quote: quote ?? undefined,
          // messages 交给服务端落库：贴图 URL 不随落库（历史显图由服务端按 aKeys 展开），剥掉防冗余
          messages: (base?.messages ?? messages).map(
            // eslint-disable-next-line @typescript-eslint/no-unused-vars -- _imgs 是刻意剥离的字段
            ({ images: _imgs, ...rest }) => rest,
          ),
          images: images.length ? images : undefined,
          ...(base?.prevKeys?.length ? { prevKeys: base.prevKeys } : {}),
          current: prev.trim() || undefined,
        }),
        { execLocal: [], segsPrefix: [] },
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
    const execLocal = (p.exec ?? []).flatMap((e) => {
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
    setParked(null);
    setStreaming(true);
    setPendingAction("对话");
    // 新思考渲染为独立块：既有分段挂在上文，本段从空开始流式（ZCode：问答记录下另开思考块）
    setLiveThought("");
    setLiveThoughtSegs(p.thoughtSegs);
    setLiveText("");
    // 问答记录提交即显示：不等首个工具事件（ask 条目已在 execLocal，后续 onTool 全量覆盖）
    setLiveExec([...execLocal]);
    roundBaseRef.current = { messages, content, toolFacts };
    try {
      const { end } = await runRound(
        buildBody({
          // 服务端落库载荷：续跑轮的对话前缀（含原指令轮）+ 素材/锁基线参数
          messages,
          current: content.trim() || undefined,
          resume: {
            runKey: p.runKey,
            answer: answers.map((a, i) => `${i + 1}. ${a.question}\n答：${a.answer || "（未回答）"}`).join("\n"),
          },
        }),
        { execLocal, segsPrefix: p.thoughtSegs },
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
