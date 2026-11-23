/** Agent 运行注册表（仿 ZCode「任务归宿主、UI 只是订阅者」）：
 *  generate 类路由把每帧顺手累积进这里，任何窗口经 /api/ai/runs 查快照续看直播。
 *  key 由各功能自定（writer:<docId> / course:<chapterId>）；挂 globalThis 防 dev HMR 重建模块时丢表。 */

import { type PendingQuestion, type ThoughtSeg } from "@/lib/ai/agent/types";

export type RunPhase = "running" | "parked" | "done" | "stopped" | "error";

/** 单帧的工具活动（观战端经 execFromFrames 转执行记录） */
export type RunFrame = { phase: "call" | "result" | "error"; name: string; detail?: string; at: string };

/** 运行快照：一轮生成的实时累积（字段名与 route 局部累积变量一一对应） */
export type RunSnapshot = {
  key: string;
  /** 功能标识（writer-doc / course-chat…），观战端只用于显示 */
  feature: string;
  /** 显示上下文（writer 场景名 / 课程章节标题） */
  label: string;
  phase: RunPhase;
  /** 当前段思考累积（续跑 = 本段从空开始；既有段在 carriedSegs） */
  thought: string;
  carriedSegs: ThoughtSeg[];
  /** 当前段思考时长（正文/工具开始即停表；null = 还在思考或纯工具轮） */
  segMs: number | null;
  /** 对话区说明累积 */
  text: string;
  frames: RunFrame[];
  /** 工件工具最近一次完整正文（null = 本轮还没写过） */
  artifact: string | null;
  /** 本轮的用户指令（仅新指令轮；观战端据此先把消息气泡同步进对话流，ZCode 多端同步同款） */
  pendingUser?: { content: string; at: string; threadId?: number };
  /** phase=parked 时的挂起信息（观战端只显示状态，不作答） */
  parked?: { kind: "ask" | "write-gate"; questions?: PendingQuestion[] };
  updatedAt: number;
};

type RunEntry = RunSnapshot & { ctrl: AbortController; subscribers: Set<(frame: unknown) => void> };

const g = globalThis as { __agentRuns?: Map<string, RunEntry> };
const runs: Map<string, RunEntry> = (g.__agentRuns ??= new Map());

/** 终态保留期：终态条目给观战端留一个轮询窗口，过期懒清除；parked 不清（可续跑） */
const TERMINAL_TTL = 15_000;

function prune() {
  const now = Date.now();
  for (const [key, e] of runs) {
    if (e.phase !== "running" && e.phase !== "parked" && now - e.updatedAt > TERMINAL_TTL) runs.delete(key);
  }
}

/** 开启一轮运行（并发防护由调用方先查 getRun） */
export function startRun(snap: Omit<RunSnapshot, "updatedAt"> & { ctrl: AbortController }): void {
  const { ctrl, ...rest } = snap;
  runs.set(snap.key, { ...rest, ctrl, subscribers: new Set(), updatedAt: Date.now() });
}

/** 帧间更新：route 在 send() 里整包同步累积变量 */
export function updateRun(key: string, patch: Partial<Omit<RunSnapshot, "key" | "feature" | "label">>): void {
  const e = runs.get(key);
  if (!e) return;
  Object.assign(e, patch, { updatedAt: Date.now() });
}

/** 把一帧广播给该会话的全部观战订阅者（发起方自己的流不经过这里） */
export function broadcastFrame(key: string, frame: unknown): void {
  const e = runs.get(key);
  if (!e) return;
  for (const cb of e.subscribers) {
    try {
      cb(frame);
    } catch {}
  }
}

/** 观战订阅（仿 ZCode session/subscribe）：立即生效（先于调用方取快照，帧不丢），返回退订函数 */
export function subscribeRun(key: string, cb: (frame: unknown) => void): (() => void) | null {
  const e = runs.get(key);
  if (!e) return null;
  e.subscribers.add(cb);
  return () => e.subscribers.delete(cb);
}

/** 结束一轮：终态写入（注册表保留 TERMINAL_TTL 供观战端收尾），ctrl 由调用方管理 */
export function endRun(key: string, phase: Exclude<RunPhase, "running">, extra?: Partial<RunSnapshot>): void {
  const e = runs.get(key);
  if (!e) return;
  e.phase = phase;
  Object.assign(e, extra ?? {}, { updatedAt: Date.now() });
}

/** 移除运行条目（终态发送完即删，观战端 active:false 收尾） */
export function removeRun(key: string): void {
  runs.delete(key);
}

export function getRun(key: string): RunSnapshot | null {
  prune();
  const e = runs.get(key);
  if (!e) return null;
  const { ctrl: _ctrl, subscribers: _subs, ...snap } = e;
  return snap;
}

/** 活跃运行清单（含 parked：观战端只对 running 起直播） */
export function listRuns(): RunSnapshot[] {
  prune();
  return [...runs.values()].map(({ ctrl: _ctrl, subscribers: _subs, ...snap }) => snap);
}

/** 显式停止（仿 ZCode session/stop）：断开连接不停止任务，这是唯一的服务端停止通道 */
export function stopRun(key: string): boolean {
  const e = runs.get(key);
  if (!e || e.phase !== "running") return false;
  e.ctrl.abort();
  return true;
}
