"use client";

import { type Dispatch, type SetStateAction } from "react";
import { streamAgent, type DonePayload, type ParkedInfo, type StreamEnd, type ToolEvent } from "@/lib/ai/agent/protocol";
import {
  AI_TOOL_LABELS,
  extractStreamingDoc,
  formatToolDetail,
  type ExecEntry,
  type ParkedState,
  type ThoughtSeg,
} from "@/lib/ai/agent/types";

/** 一轮流式过程中的可变量（handler 闭包读写，收尾时取终值） */
export type ChatRound = {
  thought: string;
  thoughtStart: number | null;
  thoughtMs: number | null;
  chatText: string;
  artifactRaw: string;
  artifactContent: string | null;
  factsExtra: string;
  /** 服务端落库后的会话 id（新会话首轮由 done/parked 帧回传） */
  id?: number;
  /** 独立对话线程 id */
  threadId?: number;
  /** 显式停止（服务端已按中止收尾落库） */
  stopped?: boolean;
  /** done 帧原样载荷（docId/factsExtra 等功能字段在里） */
  doneMeta?: DonePayload;
};

/** 完成轮的界面终值（onDone 组装消息落界面用） */
export type RoundOutcome = {
  note: string;
  segs: ThoughtSeg[];
  exec: ExecEntry[];
  factsExtra: string;
  artifact: string | null;
  stopped: boolean;
};

type UseChatStreamDeps = {
  endpoint: string;
  abortRef: { current: AbortController | null };
  setStreaming: Dispatch<SetStateAction<boolean>>;
  setPendingAction: Dispatch<SetStateAction<string>>;
  setStreamPhase: Dispatch<SetStateAction<"thinking" | "writing" | null>>;
  setLiveThought: Dispatch<SetStateAction<string>>;
  setLiveThoughtSegs: Dispatch<SetStateAction<ThoughtSeg[]>>;
  setLiveText: Dispatch<SetStateAction<string>>;
  setLiveExec: Dispatch<SetStateAction<ExecEntry[]>>;
  /** 工件直播写入（增量给 extractStreamingDoc 还原结果；终值走 onArtifact 权威覆盖） */
  onArtifactDelta?: (content: string) => void;
  onArtifact?: (content: string) => void;
  /** 起手帧：服务端建好会话行后立刻采纳 id（新会话首轮的终止/观战从此有正确目标） */
  onSessionId?: (id: number) => void;
  /** 独立对话线程 id（课程会话首轮创建后采纳） */
  onThreadId?: (threadId: number) => void;
  /** 起手帧随带的会话附件终值：同步附件栏，notices 逐条 toast（摘除/压缩清除提示） */
  onAttachments?: (atts: { key: string; name: string; ext: string; kind: string; cleared?: boolean }[], notices: string[]) => void;
  /** 挂起（ask_user 待答 / 编辑态门禁）：运行停在快照上等待，本回合不产生 assistant 消息；
   *  artifact = 挂起前已写入的正文（null = 没写过，功能侧回退显示用） */
  onParked: (p: ParkedState, info: ParkedInfo, artifact: string | null) => void;
  /** 正常完成（服务端已落库）：功能侧组装界面终态（消息/清单刷新） */
  onDone: (outcome: RoundOutcome, meta: DonePayload) => void;
  /** 连接断了但生成仍在服务端进行：转观战/轮询快照，终态由快照带回 */
  onClosed: () => void;
};

/**
 * Agent 对话的客户端一轮骨架（ZCode 同机制）：onStart/onReasoning/onTool/onText/工件增量/onParked/onDone
 * 的处理器构造、思考分段计时、parked / 主动终止 / 正常完成三种收尾、界面复位。
 * 工具帧 → 执行记录（call 入列、result/error 回填最近同工具未决条目）也在这里。
 */
export function useChatStream(deps: UseChatStreamDeps) {
  const {
    endpoint,
    abortRef,
    setStreaming,
    setPendingAction,
    setStreamPhase,
    setLiveThought,
    setLiveThoughtSegs,
    setLiveText,
    setLiveExec,
    onArtifactDelta,
    onArtifact,
    onSessionId,
    onThreadId,
    onAttachments,
    onParked,
    onDone,
    onClosed,
  } = deps;

  /** onTool 共享工厂：call 入列（ask_user → ask 条目；工件 → 写入条目）、result/error 回填最近同工具未决条目 */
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
    } else if (ev.phase === "retry") {
      const pending = [...execLocal].reverse().find((t) => t.kind === "tool" && t.label === label && !t.out);
      if (pending) pending.detail = `${pending.detail ?? label} · 重试第 ${ev.data?.attempt ?? 1} 次`;
    } else {
      const pending = [...execLocal].reverse().find((t) => t.kind === "tool" && t.label === label && !t.out);
      if (pending) {
        // 出题与 execFromFrames 同规则：结果直接显示 execute 返回话术（「已生成 N 题…」），不按字数
        pending.out =
          ev.name === "generate_quiz_questions"
            ? ev.phase === "error"
              ? `失败 · ${ev.detail ?? "未知错误"}`
              : (ev.detail ?? "已加入练习")
            : ev.phase === "error"
              ? `失败 · ${ev.detail ?? "未知错误"}`
              : `${AI_TOOL_LABELS.write_doc === label || AI_TOOL_LABELS.write_chapter === label ? "写入" : "取回"} ${ev.detail ?? 0} 字`;
        pending.tone = ev.phase === "error" ? "fail" : "ok";
      }
    }
    setLiveExec([...execLocal]);
  };

  /** 显式终止本轮生成：唯一通道是服务端 runs 端点（连接断开不停止生成，ZCode 语义）；
   *  本地 abort 只负责立刻掐断界面流，服务端随后按中止收尾落库（观战轮询/刷新可见） */
  const stopStreaming = (stopKey: string | null) => {
    if (stopKey) void fetch(`/api/ai/runs?key=${encodeURIComponent(stopKey)}&action=stop`, { method: "POST" }).catch(() => {});
    abortRef.current?.abort();
  };

  /** 一轮流式的公共骨架（新指令 / 续跑共用）：parked / 主动终止 / 正常完成三种收尾都在这里 */
  const runRound = async (
    body: unknown,
    opts: {
      /** 续跑时既有的执行记录（ask 作答轮 = 挂起轮的问答条目回填版） */
      execLocal: ExecEntry[];
      /** 续跑时既有的思考分段（新指令轮 = 空前缀） */
      segsPrefix: ThoughtSeg[];
    },
  ): Promise<{ end: StreamEnd; round: ChatRound }> => {
    const r: ChatRound = { thought: "", thoughtStart: null, thoughtMs: null, chatText: "", artifactRaw: "", artifactContent: null, factsExtra: "" };
    const ac = new AbortController();
    abortRef.current = ac;
    const end = await streamAgent(
      endpoint,
      body,
      {
        onStart: (id) => {
          r.id = id;
          onSessionId?.(id);
        },
        onThreadId: (threadId) => {
          r.threadId = threadId;
          onThreadId?.(threadId);
        },
        onAttachments: (atts, notices) => onAttachments?.(atts, notices),
        onReasoning: (delta) => {
          if (r.thoughtStart === null) {
            r.thoughtStart = Date.now();
            setStreamPhase("thinking");
          }
          r.thought += delta;
          setLiveThought(r.thought);
        },
        onTool: makeOnTool(opts.execLocal),
        onText: (delta) => {
          if (r.thoughtStart !== null && r.thoughtMs === null) {
            r.thoughtMs = Date.now() - r.thoughtStart;
            setStreamPhase("writing");
          }
          r.chatText += delta;
          setLiveText(r.chatText);
        },
        onArtifactDelta: (delta) => {
          r.artifactRaw += delta;
          onArtifactDelta?.(extractStreamingDoc(r.artifactRaw));
        },
        onArtifact: (content) => {
          r.artifactRaw = "";
          r.artifactContent = content;
          onArtifact?.(content);
        },
        onParked: (info) => {
          // ask_user / 门禁暂停：快照已落草稿库，本回合停在这里等确认（不产生 assistant 消息）；
          // 已写正文的服务端已在 parked 收尾落库，本地只做界面呈现
          if (info.id) onSessionId?.(info.id);
          if (info.threadId) onThreadId?.(info.threadId);
          onParked(
            {
              runKey: info.runKey,
              kind: info.kind,
              questions: info.questions,
              thoughtSegs: roundSegs(r, opts.segsPrefix),
              exec: [...opts.execLocal],
            },
            info,
            r.artifactContent,
          );
        },
        onDone: (payload) => {
          // 本地同步持有快照：收尾紧随流结束，读 state 会拿到旧闭包值
          r.factsExtra = typeof payload.factsExtra === "string" ? payload.factsExtra : "";
          r.id = typeof payload.id === "number" ? payload.id : r.id;
          r.threadId = typeof payload.threadId === "number" ? payload.threadId : r.threadId;
          r.stopped = payload.stopped === true;
          r.doneMeta = payload;
        },
      },
      ac.signal,
    );
    const round = r;
    // parked = 挂起等待确认：运行停在快照上，本回合没有产出，服务端已收尾
    if (end === "parked") return { end, round };
    // 连接断了（页面关闭/网络断/停止端点掐了本地流）但生成仍在服务端进行：交给功能侧转观战，
    // 终态由快照轮询/订阅带回（服务端落库完成后功能侧刷新）
    if (end === "closed") {
      onClosed();
      return { end, round };
    }
    // 落库已由服务端完成（ZCode：宿主拥有持久化），本地只组装界面状态
    onDone(
      {
        note: round.chatText.trim(),
        segs: roundSegs(round, opts.segsPrefix),
        exec: [...opts.execLocal],
        factsExtra: round.factsExtra,
        artifact: round.artifactContent,
        stopped: round.stopped === true,
      },
      round.doneMeta ?? { stopped: round.stopped === true },
    );
    return { end, round };
  };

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

  return { runRound, resetStreamUi, stopStreaming };
}

/** 本轮思考的分段终值 = 既有前缀 + 本轮一段（秒表口径对齐 ZCode：墙钟、秒级向上取整、最少 1s） */
function roundSegs(r: ChatRound, prefix: ThoughtSeg[]): ThoughtSeg[] {
  return r.thought.trim()
    ? [
        ...prefix,
        {
          text: r.thought,
          ms: Math.max(1000, r.thoughtMs ?? (r.thoughtStart !== null ? Date.now() - r.thoughtStart : 0)),
        },
      ]
    : prefix;
}
