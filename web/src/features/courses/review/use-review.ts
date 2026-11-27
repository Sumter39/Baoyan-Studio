"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/lib/toast";
import { streamAgent, type ToolEvent } from "@/lib/ai/agent/protocol";
import type { ReviewRunProjection, RunFrame } from "@/lib/ai/agent/runs";

/**
 * 课件批量生成的发起与观战（writer use-spectate 同机制）：
 * 发起窗口走 POST /api/learn/review 的 SSE 流；其他窗口每 2.5s 轮询 /api/ai/runs 发现
 * `course-review:<courseId>` 在跑即 EventSource 订阅观战（catchup 按序重放 + 逐帧），终态/gone 收尾刷新。
 * 发起端与观战端共用同一个纯 reducer：状态只从结构化事件字段推导，不从提示文本反推；
 * done 之后一律刷新数据库事实源，不把流里看到的进度当成已保存状态。
 */

export type ReviewStage = "parse" | "plan" | "write" | "commit";
export type ReviewFileStatus = "pending" | "parsing" | "parsed" | "writing" | "done" | "error";

export type ReviewFile = { id: number; name: string; status: ReviewFileStatus; detail: string; kind?: "figure" };

export type ReviewState = {
  phase: "idle" | "running" | "spectating" | "done";
  /** 运行序号：每发现 / 发起一轮新运行 +1，界面用它区分「用户退出的那一轮直播」 */
  runSeq: number;
  stage: ReviewStage;
  files: ReviewFile[];
  /** 写作期已直接落库的插图行（figures 帧）：供直播预览 figureMap 用；不进 files——
   *  files 语义是课件文件，「已解析 N 个文件」「N 个课件」等计数与轮播都按它算 */
  figures: { id: number; name: string }[];
  /** 正在解析且尚未出结果的文件 id，末位 = 最近开始的（读取卡当前显示） */
  parsing: number[];
  parsedCount: number;
  /** 正文右侧进度：读取 = 已解析文件数 / 选中数；撰写 = 已完成节 / 全部文件累计节数 */
  progress: { stage: "parse" | "write"; completed: number; total: number };
  /** 全局规划结果（到达后才启用撰写条） */
  plan: { chapters: number; sections: number } | null;
  currentFileId: number | null;
  currentSection: string | null;
  /** 批次累计产物预览（不等于已保存内容） */
  liveArtifact: string | null;
  results: ReviewRunProjection["results"];
  committed: boolean;
  /** false = 已进入提交 / 已请求停止：停止与「返回即停止」都不可用（观战端恒为 false） */
  stoppable: boolean;
  /** 已请求停止，留在流程页等服务端 done(stopped) */
  stopping: boolean;
};

export const REVIEW_IDLE: ReviewState = {
  phase: "idle",
  runSeq: 0,
  stage: "parse",
  files: [],
  figures: [],
  parsing: [],
  parsedCount: 0,
  progress: { stage: "parse", completed: 0, total: 0 },
  plan: null,
  currentFileId: null,
  currentSection: null,
  liveArtifact: null,
  results: [],
  committed: false,
  stoppable: true,
  stopping: false,
};

export type ReviewEvent =
  | { type: "batch_start"; fileIds: number[] }
  | { type: "progress"; stage: "parse" | "write"; completed: number; total: number }
  | { type: "file_complete"; fileId: number; sections: number; figures: number }
  | { type: "file_error"; fileId: number; message: string; attempts: number }
  | { type: "artifact"; content: string }
  | { type: "artifact-delta"; delta: string }
  | { type: "figures"; items: { name: string; id: number }[] }
  | (ToolEvent & { type: "tool" });

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const obj = (v: unknown): Record<string, unknown> | undefined =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;

const pendingRow = (id: number, name = ""): ReviewFile => ({ id, name, status: "pending", detail: "等待解析" });

function patchFile(files: ReviewFile[], id: number, patch: Partial<ReviewFile>): ReviewFile[] {
  const i = files.findIndex((f) => f.id === id);
  if (i < 0) return [...files, { ...pendingRow(id), ...patch }];
  return files.map((f, idx) => (idx === i ? { ...f, ...patch } : f));
}

function upsertResult(results: ReviewRunProjection["results"], r: ReviewRunProjection["results"][number]) {
  const i = results.findIndex((x) => x.fileId === r.fileId);
  return i >= 0 ? results.map((x, idx) => (idx === i ? r : x)) : [...results, r];
}

function reduceTool(s: ReviewState, ev: ToolEvent): ReviewState {
  const d = ev.data ?? {};
  const fileId = num(d.fileId);
  switch (ev.name) {
    case "parse_courseware": {
      if (fileId == null) return s;
      if (ev.phase === "result") {
        const pages = num(d.pages) ?? 0;
        const figures = num(d.figures) ?? 0;
        const known = s.files.find((f) => f.id === fileId)?.name ?? "";
        return {
          ...s,
          files: patchFile(s.files, fileId, {
            status: "parsed",
            name: str(d.name) || known,
            detail: `${pages} 页${figures ? ` · ${figures} 张插图` : ""}`,
          }),
          parsing: s.parsing.filter((id) => id !== fileId),
        };
      }
      // call / retry：最近开始且尚未出结果的文件成为当前显示；失败重试期间不离开读取态
      const known = s.files.find((f) => f.id === fileId)?.name ?? "";
      return {
        ...s,
        files: patchFile(s.files, fileId, { status: "parsing", name: str(d.name) || known }),
        parsing: [...s.parsing.filter((id) => id !== fileId), fileId],
      };
    }
    case "plan_review":
      if (ev.phase === "result") return { ...s, plan: { chapters: num(d.chapters) ?? 0, sections: num(d.totalSections) ?? 0 } };
      return { ...s, stage: s.stage === "parse" ? "plan" : s.stage };
    case "write_section": {
      // 小节完成后保留题名，直到下一节的 call 或文件收尾替换：相邻两帧同批到达，不闪「—」
      if (ev.phase === "result") return s;
      if (ev.phase === "call" || ev.phase === "retry") {
        return {
          ...s,
          stage: "write",
          currentFileId: fileId ?? s.currentFileId,
          currentSection: str(d.section) || str(ev.detail) || s.currentSection,
          files: fileId == null ? s.files : patchFile(s.files, fileId, { status: "writing" }),
        };
      }
      return s;
    }
    case "batch_commit":
      if (ev.phase === "call") return { ...s, stage: "commit", stoppable: false, currentSection: null };
      // result 也可能带空 fileIds（成功集合为空、没有文件可提交）：有文件才算已提交
      if (ev.phase === "result") return { ...s, committed: Array.isArray(d.fileIds) && d.fileIds.length > 0 };
      return s;
    default:
      return s;
  }
}

/** 纯 reducer：发起端的流事件与观战端的 catchup 重放走同一套规则 */
export function reduceReview(s: ReviewState, ev: ReviewEvent): ReviewState {
  switch (ev.type) {
    case "batch_start":
      return {
        ...s,
        stage: "parse",
        files: ev.fileIds.map((id) => s.files.find((f) => f.id === id) ?? pendingRow(id)),
        parsing: [],
        parsedCount: 0,
        progress: { stage: "parse", completed: 0, total: ev.fileIds.length },
      };
    case "artifact":
      return { ...s, liveArtifact: ev.content };
    case "artifact-delta":
      return { ...s, liveArtifact: (s.liveArtifact ?? "") + ev.delta };
    case "figures":
      // 写作期直接落库的插图行：并入 figures（不进 files，不污染课件计数），直播预览的 figureMap 立即可用真图
      return {
        ...s,
        figures: ev.items.reduce(
          (acc, item) => (acc.some((f) => f.id === item.id) ? acc : [...acc, { id: item.id, name: item.name }]),
          s.figures,
        ),
      };
    case "progress":
      return {
        ...s,
        stage: ev.stage === "write" && s.stage !== "commit" ? "write" : s.stage,
        progress: { stage: ev.stage, completed: ev.completed, total: ev.total },
      };
    case "file_complete":
      return {
        ...s,
        files: patchFile(s.files, ev.fileId, { status: "done", detail: `已写入 ${ev.sections} 节` }),
        results: upsertResult(s.results, { fileId: ev.fileId, ok: true, sections: ev.sections, figures: ev.figures }),
      };
    case "file_error":
      return {
        ...s,
        files: patchFile(s.files, ev.fileId, { status: "error", detail: ev.message }),
        parsing: s.parsing.filter((id) => id !== ev.fileId),
        currentSection: s.currentFileId === ev.fileId ? null : s.currentSection,
        results: upsertResult(s.results, { fileId: ev.fileId, ok: false, sections: 0, figures: 0, error: ev.message }),
      };
    case "tool":
      return reduceTool(s, ev);
    default:
      return s;
  }
}

/** 注册表里的一帧（观战 catchup 的 frames / 实时转发）→ reducer 事件；与课件生成无关的帧返回 null */
export function eventFromRunFrame(fr: { phase?: unknown; name?: unknown; detail?: unknown; data?: unknown }): ReviewEvent | null {
  const name = str(fr.name);
  const d = obj(fr.data) ?? {};
  const phase = fr.phase === "call" || fr.phase === "result" || fr.phase === "error" || fr.phase === "retry" ? fr.phase : "result";
  switch (name) {
    case "batch_start":
      return {
        type: "batch_start",
        fileIds: Array.isArray(d.fileIds) ? (d.fileIds as unknown[]).flatMap((x) => (typeof x === "number" ? [x] : [])) : [],
      };
    case "progress":
      return {
        type: "progress",
        stage: d.stage === "write" ? "write" : "parse",
        completed: num(d.completed) ?? 0,
        total: num(d.total) ?? 0,
      };
    case "file_complete":
      return { type: "file_complete", fileId: num(d.fileId) ?? 0, sections: num(d.sections) ?? 0, figures: num(d.figures) ?? 0 };
    case "file_error":
      return { type: "file_error", fileId: num(d.fileId) ?? 0, message: str(d.message), attempts: num(d.attempts) ?? 0 };
    case "artifact":
      return { type: "artifact", content: str(d.content) };
    case "artifact-delta":
      return { type: "artifact-delta", delta: str(d.delta) };
    case "figures":
      return {
        type: "figures",
        items: Array.isArray(d.items)
          ? (d.items as unknown[]).flatMap((x) => {
              const o = obj(x);
              const id = num(o?.id);
              const name = str(o?.name);
              return id != null && name ? [{ id, name }] : [];
            })
          : [],
      };
    case "parse_courseware":
    case "plan_review":
    case "write_section":
    case "batch_commit":
      return { type: "tool", phase, name, detail: str(fr.detail) || undefined, data: obj(fr.data) };
    default:
      return null;
  }
}

/** 观战通道的实时帧（EventSource 消息体）→ reducer 事件 */
function eventFromFrame(f: Record<string, unknown>): ReviewEvent | null {
  const type = str(f.type);
  const rest: Record<string, unknown> = { ...f };
  delete rest.type;
  return eventFromRunFrame({ phase: f.phase, name: type, detail: f.detail, data: type === "tool" ? f.data : rest });
}

export type StopOutcome = "ok" | "conflict" | "missing" | "network";

type ReviewOutcome = { stopped: boolean; committed: boolean; results: ReviewRunProjection["results"] };

export function useCourseReview(courseId: number) {
  const router = useRouter();
  const runKey = `course-review:${courseId}`;
  const [state, setState] = useState<ReviewState>(REVIEW_IDLE);
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);
  const ctrlRef = useRef<AbortController | null>(null);
  const seqRef = useRef(0);

  // 直播增量节流：token 级事件每秒几十条，逐条进 state 会把大文档预览的重渲染打满；
  // 缓冲 250ms 合并成一次追加。整份 artifact 替换到达时丢弃缓冲（权威版本已含这些内容）
  const deltaBufRef = useRef("");
  const deltaTimerRef = useRef<number | null>(null);
  const clearDeltaBuf = () => {
    deltaBufRef.current = "";
    if (deltaTimerRef.current != null) {
      window.clearTimeout(deltaTimerRef.current);
      deltaTimerRef.current = null;
    }
  };
  const apply = useCallback((ev: ReviewEvent) => {
    if (ev.type === "artifact-delta") {
      deltaBufRef.current += ev.delta;
      if (deltaTimerRef.current == null) {
        deltaTimerRef.current = window.setTimeout(() => {
          deltaTimerRef.current = null;
          const chunk = deltaBufRef.current;
          deltaBufRef.current = "";
          if (chunk) setState((s) => ({ ...s, liveArtifact: (s.liveArtifact ?? "") + chunk }));
        }, 250);
      }
      return;
    }
    if (ev.type === "artifact") clearDeltaBuf();
    setState((s) => reduceReview(s, ev));
  }, []);

  /** 收尾：清运行态并刷新数据库事实源（done 之后表格状态以库里为准）。
   *  成功提交的直播页定格终态等用户手动退出；停止 / 失败照旧自动收起 */
  const finish = useCallback(() => {
    ctrlRef.current = null;
    clearDeltaBuf();
    const prev = stateRef.current;
    setState(prev.committed && prev.phase !== "idle" ? { ...prev, phase: "done", stoppable: false, stopping: false } : REVIEW_IDLE);
    router.refresh();
  }, [router]);
  /** 关闭已完成的直播终态（运行已结束，无「查看生成直播」可回） */
  const dismiss = useCallback(() => setState(REVIEW_IDLE), []);

  /** 发起批量生成（本窗口）：点生成即执行，已生成的课件由服务端在提交时摘旧重写 */
  const start = useCallback(
    async (targets: { id: number; name: string }[]) => {
      if (stateRef.current.phase === "running" || stateRef.current.phase === "spectating" || !targets.length) return;
      seqRef.current += 1;
      setState({
        ...REVIEW_IDLE,
        phase: "running",
        runSeq: seqRef.current,
        files: targets.map((t) => pendingRow(t.id, t.name)),
        progress: { stage: "parse", completed: 0, total: targets.length },
      });
      const ctrl = new AbortController();
      ctrlRef.current = ctrl;
      const names = new Map(targets.map((t) => [t.id, t.name]));
      const nameOf = (id: number) => names.get(id) ?? `课件 ${id}`;
      // 回调赋值放进对象：let 变量在闭包里赋值后，TS 在 await 之后仍按初值 null 收窄
      const out: { done: ReviewOutcome | null; failure: string | null } = { done: null, failure: null };
      try {
        const end = await streamAgent(
          "/api/learn/review",
          { courseId, fileIds: targets.map((t) => t.id) },
          {
            onEvent: (type, payload) => {
              if (type === "review_start") return; // 凭证已废除，任意窗口可停
              const ev = eventFromRunFrame({ phase: "result", name: type, data: payload });
              if (ev) apply(ev);
            },
            onTool: (ev) => apply({ type: "tool", ...ev }),
            onArtifact: (content) => apply({ type: "artifact", content }),
            onArtifactDelta: (delta) => apply({ type: "artifact-delta", delta }),
            onDone: (p) => {
              out.done = {
                stopped: p.stopped,
                committed: p.committed === true,
                results: Array.isArray(p.results) ? (p.results as ReviewRunProjection["results"]) : [],
              };
            },
          },
          ctrl.signal,
        );
        if (!out.done && !out.failure && end === "closed") {
          // 流被提前掐断（网络 / 页面切换）：任务归宿主，本窗口转为观战续看
          ctrlRef.current = null;
          setState((s) => ({ ...s, phase: "spectating", stoppable: true, stopping: false }));
          return;
        }
      } catch (e) {
        out.failure = e instanceof Error ? e.message : "生成失败";
      }
      // 收尾提示：只有 committed 才算成功；stopped、规划失败、提交失败都不提示生成成功
      const results = out.done?.results ?? [];
      const ok = results.filter((r) => r.ok);
      const bad = results.filter((r) => !r.ok);
      if (out.failure) toast.error(out.failure);
      else if (out.done?.stopped) toast.info("生成已停止，本次结果未写入");
      else if (out.done?.committed) {
        if (bad.length) {
          toast(`已完成 ${ok.length} 个课件，${bad.length} 个失败`);
          for (const b of bad.slice(0, 3)) toast.error(`${nameOf(b.fileId)}：${b.error ?? "生成失败"}`);
        } else {
          toast.success(`已完成 ${ok.length} 个课件`);
        }
      } else if (bad.length === 1) {
        toast.error(`${nameOf(bad[0].fileId)}：${bad[0].error ?? "生成失败"}`);
      } else {
        toast.error(`${bad.length} 个课件全部生成失败`);
      }
      finish();
    },
    [apply, courseId, finish],
  );

  /** 显式停止（服务端唯一停止通道）：带上发起窗口的私有凭证；done(stopped) 到达后才由 start 收尾。
   *  被拒 / 提交中 / 运行已结束 / 没送到时撤销「停止中」；提交中保持不可停止，其余恢复可重试 */
  const stop = useCallback(async (): Promise<StopOutcome> => {
    setState((s) => (s.stoppable ? { ...s, stoppable: false, stopping: true } : s));
    let outcome: StopOutcome;
    try {
      const res = await fetch(`/api/ai/runs?key=${encodeURIComponent(runKey)}`, {
        method: "POST",
      });
      outcome = res.ok ? "ok" : res.status === 409 ? "conflict" : "missing";
    } catch {
      outcome = "network";
    }
    if (outcome !== "ok") {
      setState((s) => (s.phase === "running" || s.phase === "spectating" ? { ...s, stopping: false, stoppable: outcome !== "conflict" } : s));
    }
    return outcome;
  }, [runKey]);

  // 观战发现：本窗口空闲（含已完成终态停留时）轮询运行清单
  useEffect(() => {
    if (state.phase === "running" || state.phase === "spectating") return;
    const t = window.setInterval(() => {
      fetch("/api/ai/runs")
        .then((r) => r.json())
        .then((j: { runs?: { key: string; phase: string }[] }) => {
          if (stateRef.current.phase === "running" || stateRef.current.phase === "spectating") return;
          const run = (j.runs ?? []).find((x) => x.key === runKey && x.phase === "running");
          if (run) {
            seqRef.current += 1;
            setState({ ...REVIEW_IDLE, phase: "spectating", runSeq: seqRef.current, stoppable: true });
          }
        })
        .catch(() => {});
    }, 2500);
    return () => window.clearInterval(t);
  }, [state.phase, runKey]);

  // 观战直播：SSE 订阅（catchup 把 frames 按序重放对齐进度，之后与发起方同帧）
  useEffect(() => {
    if (state.phase !== "spectating") return;
    let alive = true;
    const es = new EventSource(`/api/ai/runs/stream?key=${encodeURIComponent(runKey)}`);
    const finishSpectate = () => {
      if (!alive) return;
      alive = false;
      es.close();
      finish();
    };
    es.onmessage = (ev) => {
      if (!alive) return;
      let f: Record<string, unknown>;
      try {
        f = JSON.parse(ev.data) as Record<string, unknown>;
      } catch {
        return;
      }
      if (f.type === "catchup") {
        if (f.phase !== "running") {
          finishSpectate();
          return;
        }
        let next: ReviewState = { ...REVIEW_IDLE, phase: "spectating", runSeq: stateRef.current.runSeq, stoppable: true };
        for (const fr of Array.isArray(f.frames) ? (f.frames as RunFrame[]) : []) {
          const event = eventFromRunFrame(fr);
          if (event) next = reduceReview(next, event);
        }
        if (typeof f.artifact === "string" && f.artifact) next = { ...next, liveArtifact: f.artifact };
        setState(next);
        return;
      }
      const type = str(f.type);
      if (type === "done" || type === "error" || type === "parked" || type === "gone") {
        finishSpectate();
        return;
      }
      const event = eventFromFrame(f);
      if (event) apply(event);
    };
    // 断线由 EventSource 自动重连，服务端重发 catchup 对齐
    return () => {
      alive = false;
      es.close();
    };
  }, [apply, state.phase, runKey, finish]);

  return { state, start, stop, dismiss };
}
