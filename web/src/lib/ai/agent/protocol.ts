/** Agent 对话的 SSE 传输层：帧格式与解析两端共用，改协议只动这个文件。 */

/** 编码一帧 SSE 数据（generate 类路由下发用） */
export const encodeSseFrame = (payload: unknown): string => `data: ${JSON.stringify(payload)}\n\n`;

/** 工具活动帧载荷（生成循环内模型发起的库内查询）：data = 结构化载荷（进度、当前文件 / 小节、文件级结果），
 *  前端直接取字段，不从 detail 文本反推状态；retry = 自动重试（课件读取 / 小节撰写） */
export type ToolEvent = {
  phase: "call" | "result" | "error" | "retry";
  name: string;
  detail?: string;
  data?: Record<string, unknown>;
};

export type ParkedQuestions = { question: string; options: string[]; multiSelect?: boolean }[];

/** parked 帧载荷：ask = 模型调 ask_user 暂停待答；write-gate = 工件写入前的编辑态门禁（确认后 AI 才写）。
 *  id = 会话 id（新会话由服务端创建行后回传，客户端据此落 savedId） */
export type ParkedInfo = {
  runKey: string;
  kind: "ask" | "write-gate";
  questions?: ParkedQuestions;
  id?: number;
  /** 独立对话线程 id（课程会话由服务端首轮创建） */
  threadId?: number;
};

/** done 帧载荷：stopped = 显式停止（服务端已按中止收尾落库）；其余字段由各功能收尾时并入（如 docId/factsExtra） */
export type DonePayload = { stopped: boolean } & Record<string, unknown>;

/** 会话附件的前端视图（start 帧随带；不含正文与资产路径） */
export type SessionAttachmentView = { key: string; name: string; ext: string; kind: string; cleared?: boolean };

export type AgentStreamHandlers = {
  /** 起手帧：服务端建好会话行后立刻通告 id（新会话第一轮终止/采纳都靠它） */
  onStart?: (id: number) => void;
  /** 独立对话线程 id（与 start/parked/done 帧同步） */
  onThreadId?: (threadId: number) => void;
  /** 起手帧随带的会话附件终值（upsert/摘除/压缩后）：发起窗口同步附件栏并逐条 toast 移除提示 */
  onAttachments?: (atts: SessionAttachmentView[], notices: string[]) => void;
  /** 模型思考流增量 */
  onReasoning?: (delta: string) => void;
  /** 对话区说明增量 */
  onText?: (delta: string) => void;
  /** 工具调用活动（执行记录用） */
  onTool?: (ev: ToolEvent) => void;
  /** 标准帧之外的功能私有帧（课件批量的 review_start / batch_start / progress / file_error…）：type + 原样载荷 */
  onEvent?: (type: string, payload: Record<string, unknown>) => void;
  /** 工件写入入参 JSON 增量（正文区直播写入用，客户端增量还原 content） */
  onArtifactDelta?: (delta: string) => void;
  /** 工件写入调用完成：完整正文（权威值，覆盖增量渲染） */
  onArtifact?: (content: string) => void;
  /** 挂起：ask_user 待答 / 编辑态门禁，本轮已暂停 */
  onParked?: (info: ParkedInfo) => void;
  /** 流结束；服务端已落库，额外字段随 payload 带回 */
  onDone?: (payload: DonePayload) => void;
};

/** 流的结束方式：done = 正常完成；parked = ask_user / 门禁暂停（客户端不应走收尾落库）；closed = 流被提前关闭 */
export type StreamEnd = "done" | "parked" | "closed";

/** 发起生成请求并按帧分发事件；HTTP 错误、网络错误与流内 error 事件都以异常抛出。
 *  signal = 客户端终止（流式中点停止方块）；主动 abort 静默返回 "closed"，由调用方按中止收尾。
 *  返回结束方式——parked 时调用方必须跳过「完成落库」（运行已暂停在快照上，等待确认续跑） */
export async function streamAgent(endpoint: string, body: unknown, handlers: AgentStreamHandlers, signal?: AbortSignal): Promise<StreamEnd> {
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) {
    const j = await res.json().catch(() => ({ error: "请求失败" }));
    throw new Error(j.error ?? "生成请求失败");
  }
  const reader = res.body.getReader();
  try {
    return await readFrames(reader, handlers);
  } catch (e) {
    if ((e as { name?: string } | null)?.name === "AbortError") return "closed";
    throw e;
  }
}

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const num = (v: unknown): number | undefined => (typeof v === "number" ? v : undefined);
const obj = (v: unknown): Record<string, unknown> | undefined =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;

/** 逐帧读取与分发（AbortError 由上层按主动终止处理） */
async function readFrames(reader: ReadableStreamDefaultReader<Uint8Array>, handlers: AgentStreamHandlers): Promise<StreamEnd> {
  const dec = new TextDecoder();
  let buf = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let idx: number;
    while ((idx = buf.indexOf("\n\n")) !== -1) {
      const frame = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      if (!frame.startsWith("data: ")) continue;
      // 帧由同一仓库的 generate 类路由发出，形状受控，按字段取用；额外字段随 done 原样透传
      let ev: Record<string, unknown>;
      try {
        ev = JSON.parse(frame.slice(6)) as Record<string, unknown>;
      } catch {
        continue;
      }
      const { type } = ev;
      if (type === "start") {
        handlers.onStart?.(num(ev.id) ?? 0);
        if (num(ev.threadId) != null) handlers.onThreadId?.(num(ev.threadId)!);
        if (Array.isArray(ev.atts)) {
          handlers.onAttachments?.(
            ev.atts as SessionAttachmentView[],
            Array.isArray(ev.attNotices) ? (ev.attNotices.map(str).filter(Boolean)) : [],
          );
        }
      } else if (type === "reasoning") handlers.onReasoning?.(str(ev.delta));
      else if (type === "text") handlers.onText?.(str(ev.delta));
      else if (type === "tool") {
        if (ev.phase === "call" || ev.phase === "result" || ev.phase === "error" || ev.phase === "retry")
          handlers.onTool?.({ phase: ev.phase, name: str(ev.name), detail: str(ev.detail) || undefined, data: obj(ev.data) });
      } else if (type === "artifact-delta") handlers.onArtifactDelta?.(str(ev.delta));
      else if (type === "artifact") handlers.onArtifact?.(str(ev.content));
      else if (type === "parked") {
        handlers.onParked?.({
          runKey: str(ev.runKey),
          kind: ev.kind === "write-gate" ? "write-gate" : "ask",
          questions: ev.questions as ParkedQuestions | undefined,
          id: num(ev.id),
          threadId: num(ev.threadId),
        });
        return "parked";
      } else if (type === "error") throw new Error(str(ev.message) || "生成失败");
      else if (type === "done") {
        const rest = { ...ev };
        delete rest.type;
        handlers.onDone?.({ ...rest, stopped: ev.stopped === true });
        return "done";
      } else handlers.onEvent?.(str(type), ev);
    }
  }
  return "closed";
}
