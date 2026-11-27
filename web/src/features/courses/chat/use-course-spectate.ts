"use client";

import { useEffect, useRef, type Dispatch, type SetStateAction } from "react";
import {
  AI_TOOL_LABELS,
  execFromFrames,
  extractStreamingDoc,
  formatToolDetail,
  type ExecEntry,
  type ThoughtSeg,
} from "@/lib/ai/agent/types";

type SpectateDeps = {
  /** 当前选中的独立对话线程；只订阅该线程的运行 */
  threadId: number | null;
  streaming: boolean;
  spectateId: number | null;
  setSpectateId: Dispatch<SetStateAction<number | null>>;
  setStreaming: Dispatch<SetStateAction<boolean>>;
  setPendingAction: Dispatch<SetStateAction<string>>;
  setStreamPhase: Dispatch<SetStateAction<"thinking" | "writing" | null>>;
  setLiveThought: Dispatch<SetStateAction<string>>;
  setLiveThoughtSegs: Dispatch<SetStateAction<ThoughtSeg[]>>;
  setLiveText: Dispatch<SetStateAction<string>>;
  setLiveExec: Dispatch<SetStateAction<ExecEntry[]>>;
  /** 观战端同步发起方的用户指令气泡（落库行刷新前先见到，与发起方观感一致）；threadId = 指令所在线程 */
  onPendingUser: (chapterId: number, content: string, at: string, threadId?: number) => void;
  /** 章节正文的直播增量（workbench 以 overlay 呈现） */
  onChapterLive: (chapterId: number, content: string) => void;
  /** 观战结束（终态/parked/gone）：清 live 状态并拉落库结果收尾；threadId = 运行轮落库的线程 */
  onExit: (chapterId: number, threadId?: number) => void;
};

/**
 * 跨窗口观战直播（writer use-spectate 同机制）：轮询运行清单发现当前独立线程在跑
 * → SSE 订阅 /api/ai/runs/stream，先收 catchup 再逐帧接续与发起方相同的帧流；
 * 终态/parked/gone 即退出观战拉落库结果。观战窗口只看不发：ask_user 待答与门禁不渲染表单。
 */
export function useCourseSpectate(deps: SpectateDeps) {
  const {
    threadId,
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
    onPendingUser,
    onChapterLive,
    onExit,
  } = deps;

  /** 运行轮落库的线程（catchup 的 pendingUser 带出；退出收尾按它刷新） */
  const runThreadIdRef = useRef<number | undefined>(undefined);
  const runKeyRef = useRef<string | null>(null);
  const runChapterRef = useRef<number | null>(null);

  /** 当前线程出现在活跃运行清单时进入观战；同章其他线程的运行不串台 */
  useEffect(() => {
    if (spectateId !== null || streaming || threadId == null || threadId < 0) return;
    let alive = true;
    const t = window.setInterval(() => {
      fetch("/api/ai/runs")
        .then((r) => r.json())
        .then((j: { runs?: { key: string; phase: string; threadId?: number; sessionId?: number }[] }) => {
          if (!alive) return;
          const run = (j.runs ?? []).find((x) => x.threadId === threadId && x.phase === "running" && x.sessionId != null);
          if (!run) return;
          runKeyRef.current = run.key;
          runChapterRef.current = run.sessionId!;
          runThreadIdRef.current = threadId;
          setStreaming(true);
          setPendingAction("回答");
          setSpectateId(threadId);
        })
        .catch(() => {});
    }, 2500);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, [spectateId, streaming, threadId, setStreaming, setPendingAction, setSpectateId]);

  /** 退出观战并回到服务端落库后的正常模式 */
  const exitSpectate = (chapterId: number, threadId?: number) => {
    setSpectateId(null);
    setStreaming(false);
    setPendingAction("");
    setStreamPhase(null);
    setLiveThought("");
    setLiveThoughtSegs([]);
    setLiveText("");
    setLiveExec([]);
    onExit(chapterId, threadId);
  };

  /** 观战直播（仿 ZCode session/subscribe）：SSE 订阅生成帧——先收 catchup（当前累积进度），
   *  再逐字接续与发起方相同的帧流；终态/parked/gone 即退出观战并拉落库结果 */
  useEffect(() => {
    if (spectateId === null) return;
    const chapterId = runChapterRef.current;
    const runKey = runKeyRef.current;
    if (chapterId == null || !runKey) return;
    // 进入观战：复位残留的上一轮 live 状态，从 catchup 当前进度开始
    setLiveThought("");
    setLiveThoughtSegs([]);
    setLiveText("");
    setLiveExec([]);
    setStreamPhase(null);
    setPendingAction("回答");
    let artifactRaw = "";
    let alive = true;
    const finish = () => {
      if (!alive) return;
      alive = false;
      es.close();
      exitSpectate(chapterId, runThreadIdRef.current);
    };
    const es = new EventSource(`/api/ai/runs/stream?key=${encodeURIComponent(runKey)}`);
    es.onmessage = (ev) => {
      if (!alive) return;
      let f: {
        type?: string;
        phase?: string;
        name?: string;
        detail?: string;
        thought?: string;
        carriedSegs?: ThoughtSeg[];
        text?: string;
        frames?: { phase: "call" | "result" | "error"; name: string; detail?: string; at?: string }[];
        artifact?: string | null;
        delta?: string;
        content?: string;
        pendingUser?: { content: string; at: string; threadId?: number };
      };
      try {
        f = JSON.parse(ev.data);
      } catch {
        return;
      }
      switch (f.type) {
        case "catchup": {
          if (f.phase !== "running") {
            finish();
            return;
          }
          const pu = f.pendingUser;
          if (pu?.content) {
            if (pu.threadId != null) runThreadIdRef.current = pu.threadId;
            onPendingUser(chapterId, pu.content, pu.at, pu.threadId);
          }
          setLiveThoughtSegs(f.carriedSegs ?? []);
          setLiveThought(f.thought ?? "");
          setLiveText(f.text ?? "");
          setLiveExec(execFromFrames(f.frames ?? []));
          setStreamPhase(f.text ? "writing" : f.thought ? "thinking" : null);
          artifactRaw = "";
          if (f.artifact) onChapterLive(chapterId, f.artifact);
          break;
        }
        case "reasoning": {
          setStreamPhase((p) => p ?? "thinking");
          setLiveThought((t) => t + (f.delta ?? ""));
          break;
        }
        case "text": {
          setStreamPhase("writing");
          setLiveText((t) => t + (f.delta ?? ""));
          break;
        }
        case "tool": {
          // 与发起方 makeOnTool 同构：call 入列、result/error 回填最近同工具未决条目
          if (!f.name || (f.phase !== "call" && f.phase !== "result" && f.phase !== "error")) break;
          const at = new Date().toISOString();
          setLiveExec((cur) => {
            const next = [...cur];
            const label = AI_TOOL_LABELS[f.name!] ?? f.name!;
            if (f.name === "ask_user" && f.phase === "call") {
              let q = f.detail ?? "";
              try {
                const j = JSON.parse(f.detail ?? "") as { questions?: { question?: string }[] };
                if (j.questions?.length) q = `${j.questions.length} 题：${j.questions.map((x) => x.question).join(" / ")}`;
              } catch {}
              next.push({ kind: "ask", label, detail: q.length > 80 ? `${q.slice(0, 80)}…` : q, at });
            } else if (f.phase === "call") {
              next.push({ kind: "tool", label, detail: formatToolDetail(f.detail), at });
            } else {
              const pending = [...next].reverse().find((t) => t.kind === "tool" && t.label === label && !t.out);
              if (pending) {
                pending.out =
                  f.phase === "error"
                    ? `失败 · ${f.detail ?? "未知错误"}`
                    : f.name === "generate_quiz_questions"
                      ? (f.detail ?? "已加入练习")
                      : `${f.name === "write_chapter" ? "写入" : "取回"} ${f.detail ?? 0} 字`;
                pending.tone = f.phase === "error" ? "fail" : "ok";
              }
            }
            return next;
          });
          break;
        }
        case "artifact": {
          artifactRaw = "";
          onChapterLive(chapterId, f.content ?? "");
          break;
        }
        case "artifact-delta": {
          artifactRaw += f.delta ?? "";
          onChapterLive(chapterId, extractStreamingDoc(artifactRaw));
          break;
        }
        case "parked": {
          finish();
          break;
        }
        case "done": {
          finish();
          break;
        }
        case "gone": {
          finish();
          break;
        }
      }
    };
    // 断线由 EventSource 自动重连，重连后服务端会重发 catchup 对齐进度
    return () => {
      alive = false;
      es.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spectateId]);

  /** 观战中切走线程：静默退出并拉取该线程的落库结果 */
  useEffect(() => {
    if (spectateId !== null && threadId !== spectateId && runChapterRef.current != null) {
      exitSpectate(runChapterRef.current, runThreadIdRef.current);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [threadId, spectateId]);
}
