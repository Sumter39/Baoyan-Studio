import { useCallback, useEffect, useRef, type Dispatch, type SetStateAction } from "react";
import {
  AI_TOOL_LABELS,
  execFromFrames,
  extractStreamingDoc,
  formatToolDetail,
  type ChatMsg,
  type ExecEntry,
  type ThoughtSeg,
} from "@/lib/ai/agent/types";
import { type DocRow } from "@/lib/writer";
import { fetchDocs } from "@/lib/writer/client";

type SpectateDeps = {
  savedIdRef: { current: number | null };
  abortRef: { current: AbortController | null };
  spectateId: number | null;
  savedId: number | null;
  streaming: boolean;
  loadCommits: (docId: number) => void;
  setStreaming: Dispatch<SetStateAction<boolean>>;
  setPendingAction: Dispatch<SetStateAction<string>>;
  setSpectateId: Dispatch<SetStateAction<number | null>>;
  setStreamPhase: Dispatch<SetStateAction<"thinking" | "writing" | null>>;
  setLiveThought: Dispatch<SetStateAction<string>>;
  setLiveThoughtSegs: Dispatch<SetStateAction<ThoughtSeg[]>>;
  setLiveText: Dispatch<SetStateAction<string>>;
  setLiveExec: Dispatch<SetStateAction<ExecEntry[]>>;
  setMessages: Dispatch<SetStateAction<ChatMsg[]>>;
  setDocs: Dispatch<SetStateAction<DocRow[] | null>>;
  setContent: Dispatch<SetStateAction<string>>;
  setToolFacts: Dispatch<SetStateAction<string>>;
};

export function useSpectate(deps: SpectateDeps) {
  const {
    savedIdRef,
    abortRef,
    loadCommits,
    spectateId,
    savedId,
    streaming,
    setStreaming,
    setPendingAction,
    setSpectateId,
    setStreamPhase,
    setLiveThought,
    setLiveThoughtSegs,
    setLiveText,
    setLiveExec,
    setMessages,
    setDocs,
    setContent,
    setToolFacts,
  } = deps;

  // loadCommits 由调用方每次渲染重建；用 ref 保持退出观战回调稳定，避免 SSE 随渲染重连。
  const loadCommitsRef = useRef(loadCommits);
  useEffect(() => {
    loadCommitsRef.current = loadCommits;
  }, [loadCommits]);

  // —— 跨窗口直播（观战）——
  /** 触发：本会话出现在服务端活跃运行清单（且不是本窗口自己在生成）→ 进入观战态 */
  useEffect(() => {
    if (spectateId !== null || streaming) return;
    let alive = true;
    const t = window.setInterval(() => {
      const id = savedIdRef.current;
      if (!id || abortRef.current) return;
      fetch("/api/ai/runs")
        .then((r) => r.json())
        .then((j: { runs?: { key: string; phase: string }[] }) => {
          if (!alive || savedIdRef.current !== id || abortRef.current) return;
          if ((j.runs ?? []).some((x) => x.key === `writer:${id}` && x.phase === "running")) {
            // streaming 置 true：live 块（思考/执行记录/正文流）只在流式态渲染，观感与发起方一致
            setStreaming(true);
            setPendingAction("对话");
            setSpectateId(id);
          }
        })
        .catch(() => {});
    }, 2500);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, [abortRef, savedIdRef, setPendingAction, setSpectateId, setStreaming, spectateId, streaming]);

  /** 退出观战并回到服务端落库后的正常模式（终态/parked/条目消失共用） */
  const exitSpectate = useCallback((id: number) => {
    setSpectateId(null);
    setStreaming(false);
    setPendingAction("");
    setStreamPhase(null);
    setLiveThought("");
    setLiveThoughtSegs([]);
    setLiveText("");
    setLiveExec([]);
    void (async () => {
      try {
        const list = await fetchDocs();
        setDocs(list);
        const d = list.find((x) => x.id === id);
        if (!d || savedIdRef.current !== id) return;
        const msgs = JSON.parse(d.messages || "[]");
        setMessages(
          Array.isArray(msgs)
            ? msgs.filter((m: ChatMsg) => m && (m.role === "user" || m.role === "assistant" || m.role === "system") && typeof m.content === "string")
            : [],
        );
        setContent(d.content);
        const f = JSON.parse(d.facts || "{}");
        setToolFacts(typeof f.toolFacts === "string" ? f.toolFacts : "");
        void loadCommitsRef.current(id);
      } catch {}
    })();
  }, [
    savedIdRef,
    setSpectateId,
    setStreaming,
    setPendingAction,
    setStreamPhase,
    setLiveThought,
    setLiveThoughtSegs,
    setLiveText,
    setLiveExec,
    setDocs,
    setMessages,
    setContent,
    setToolFacts,
  ]);

  /** 观战直播（仿 ZCode session/subscribe）：SSE 订阅生成帧——先收 catchup（当前累积进度），
   *  再逐字接续与发起方相同的帧流；终态/parked/gone 即退出观战并拉落库结果 */
  useEffect(() => {
    if (spectateId === null) return;
    // 进入观战：复位残留的上一轮 live 状态，从 catchup 当前进度开始
    setLiveThought("");
    setLiveThoughtSegs([]);
    setLiveText("");
    setLiveExec([]);
    setStreamPhase(null);
    setPendingAction("对话");
    let artifactRaw = "";
    let alive = true;
    // artifact-delta 缓冲 250ms 合并落地：逐 token 全量 sanitize 会让成稿区更新一顿一顿
    let deltaTimer: ReturnType<typeof setTimeout> | null = null;
    const flushDelta = () => {
      if (deltaTimer != null) {
        window.clearTimeout(deltaTimer);
        deltaTimer = null;
      }
      setContent(extractStreamingDoc(artifactRaw));
    };
    const finish = () => {
      if (!alive) return;
      alive = false;
      if (deltaTimer != null) {
        window.clearTimeout(deltaTimer);
        deltaTimer = null;
      }
      es.close();
      exitSpectate(spectateId);
    };
    const es = new EventSource(`/api/ai/runs/stream?key=${encodeURIComponent(`writer:${spectateId}`)}`);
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
        pendingUser?: { content: string; at: string };
        stopped?: boolean;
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
            setMessages((cur) => {
              const last = cur[cur.length - 1];
              if (last?.role === "user" && last.content === pu.content) return cur;
              return [...cur, { role: "user", at: pu.at, content: pu.content }];
            });
          }
          setLiveThoughtSegs(f.carriedSegs ?? []);
          setLiveThought(f.thought ?? "");
          setLiveText(f.text ?? "");
          setLiveExec(execFromFrames(f.frames ?? []));
          setStreamPhase(f.text ? "writing" : f.thought ? "thinking" : null);
          artifactRaw = "";
          if (f.artifact) setContent(f.artifact);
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
          const frame = { phase: f.phase, name: f.name, detail: f.detail, at: new Date().toISOString() };
          setLiveExec((cur) => {
            const next = [...cur];
            const label = AI_TOOL_LABELS[f.name!] ?? f.name!;
            if (f.name === "ask_user" && f.phase === "call") {
              let q = f.detail ?? "";
              try {
                const j = JSON.parse(f.detail ?? "") as { questions?: { question?: string }[] };
                if (j.questions?.length) q = `${j.questions.length} 题：${j.questions.map((x) => x.question).join(" / ")}`;
              } catch {}
              next.push({ kind: "ask", label, detail: q.length > 80 ? `${q.slice(0, 80)}…` : q, at: frame.at });
            } else if (f.phase === "call") {
              next.push({ kind: "tool", label, detail: formatToolDetail(f.detail), at: frame.at });
            } else {
              const pending = [...next].reverse().find((t) => t.kind === "tool" && t.label === label && !t.out);
              if (pending) {
                pending.out = f.phase === "error" ? `失败 · ${f.detail ?? "未知错误"}` : `${f.name === "write_doc" ? "写入" : "取回"} ${f.detail ?? 0} 字`;
                pending.tone = f.phase === "error" ? "fail" : "ok";
              }
            }
            return next;
          });
          break;
        }
        case "artifact": {
          if (deltaTimer != null) {
            window.clearTimeout(deltaTimer);
            deltaTimer = null;
          }
          artifactRaw = "";
          setContent(f.content ?? "");
          break;
        }
        case "artifact-delta": {
          artifactRaw += f.delta ?? "";
          if (deltaTimer == null) {
            deltaTimer = setTimeout(() => {
              deltaTimer = null;
              flushDelta();
            }, 250);
          }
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
  }, [
    exitSpectate,
    spectateId,
    setContent,
    setLiveExec,
    setLiveThought,
    setLiveThoughtSegs,
    setLiveText,
    setMessages,
    setPendingAction,
    setStreamPhase,
  ]);

  /** 观战中切走会话（自动落会话/手动载入）：静默退出观战态，不打扰目标会话 */
  useEffect(() => {
    if (spectateId !== null && savedId !== spectateId) {
      setSpectateId(null);
      setStreaming(false);
      setPendingAction("");
      setStreamPhase(null);
      setLiveThought("");
      setLiveThoughtSegs([]);
      setLiveText("");
      setLiveExec([]);
    }
  }, [
    savedId,
    spectateId,
    setPendingAction,
    setLiveExec,
    setLiveText,
    setLiveThought,
    setLiveThoughtSegs,
    setSpectateId,
    setStreamPhase,
    setStreaming,
  ]);
}
