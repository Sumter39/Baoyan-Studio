/** Agent 运行注册表（仿 ZCode「任务归宿主、UI 只是订阅者」）：
 *  generate 类路由把每帧顺手累积进这里，任何窗口经 /api/ai/runs 查快照续看直播。
 *  key 由各功能自定（writer:<docId> / course:<chapterId> / course-review:<courseId>）；挂 globalThis 防 dev HMR 重建模块时丢表。 */

import { type PendingQuestion, type ThoughtSeg } from "@/lib/ai/agent/types";

export type RunPhase = "running" | "parked" | "done" | "stopped" | "error";

/** 单帧的工具活动（观战端经 execFromFrames 转执行记录） */
export type RunFrame = {
  phase: "call" | "result" | "error" | "retry";
  name: string;
  detail?: string;
  /** 结构化载荷（进度、当前文件 / 小节、文件级结果）：前端与 catchup 直接取字段，不从 detail 文本反推 */
  data?: Record<string, unknown>;
  at: string;
};

/** 课件批量生成在快照上的最新投影：观战 catchup 据此重建流程状态，不依赖文本 */
export type ReviewRunProjection = {
  fileIds: number[];
  progress?: { stage: "parse" | "write"; completed: number; total: number };
  results: { fileId: number; ok: boolean; sections: number; figures: number; error?: string }[];
  committed?: boolean;
  stopped?: boolean;
};

/** 运行快照：一轮生成的实时累积（字段名与 route 局部累积变量一一对应） */
export type RunSnapshot = {
  key: string;
  /** 功能标识（writer-doc / course-chat…），观战端只用于显示 */
  feature: string;
  /** 显示上下文（writer 场景名 / 课程章节标题） */
  label: string;
  /** 运行所属资料会话 id（writer 文档 / 课程章节） */
  sessionId?: number;
  /** 独立对话线程 id（课程会话；观战按线程订阅） */
  threadId?: number;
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
  /** false = 已进入提交，停止端点返回 409；缺省视为可停止 */
  stoppable?: boolean;
  /** 课件批量生成的最新投影（fileIds / progress / results / committed / stopped） */
  review?: ReviewRunProjection;
  updatedAt: number;
};

/** 停止闸门：running 可停；stopping = 已受理停止、等管线收口；committing = 提交中不可停 */
type RunGate = "running" | "stopping" | "committing";

type RunEntry = RunSnapshot & {
  ctrl: AbortController;
  subscribers: Set<(frame: unknown) => void>;
  gate: RunGate;
};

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

/** 复制并去掉一组字段（控制句柄与私有停止凭证不进对外快照） */
function omit<T extends object, K extends keyof T>(obj: T, keys: readonly K[]): Omit<T, K> {
  const out = { ...obj } as Partial<T>;
  for (const k of keys) delete out[k];
  return out as Omit<T, K>;
}

function snapshotOf(e: RunEntry): RunSnapshot {
  return omit(e, ["ctrl", "subscribers", "gate"]);
}

/** 开启一轮运行（并发防护由调用方先查 getRun） */
export function startRun(
  snap: Omit<RunSnapshot, "updatedAt"> & { ctrl: AbortController },
): void {
  const { ctrl, ...rest } = snap;
  runs.set(snap.key, {
    ...rest,
    ctrl,
    subscribers: new Set(),
    gate: "running",
    updatedAt: Date.now(),
  });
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
  return snapshotOf(e);
}

/** 活跃运行清单（含 parked：观战端只对 running 起直播） */
export function listRuns(): RunSnapshot[] {
  prune();
  return [...runs.values()].map(snapshotOf);
}

export type StopOutcome = "ok" | "missing" | "conflict";

/**
 * 显式停止（仿 ZCode session/stop）：断开连接不停止任务，这是唯一的服务端停止通道。
 * 与 beginCommit 在同一个同步步骤里竞争闸门，谁先到谁生效：停止先到 → 提交放弃；提交先到 → 返回 conflict。
 * 单用户本地应用：发起 / 观战任何窗口都可停——用户不一定停在发起窗口那个界面。
 */
export function stopRun(key: string): StopOutcome {
  const e = runs.get(key);
  if (!e || e.phase !== "running") return "missing";
  if (e.gate !== "running") return "conflict";
  e.gate = "stopping";
  e.ctrl.abort();
  e.updatedAt = Date.now();
  return "ok";
}

/** 进入提交：只有 gate=running 能成功，成功后运行不可停止（快照 stoppable=false） */
export function beginCommit(key: string): boolean {
  const e = runs.get(key);
  if (!e || e.phase !== "running" || e.gate !== "running") return false;
  e.gate = "committing";
  e.stoppable = false;
  e.updatedAt = Date.now();
  return true;
}
