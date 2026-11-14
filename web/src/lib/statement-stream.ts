/** 文书生成的 SSE 传输层：帧格式与解析两端共用，改协议只动这个文件。 */

/** 编码一帧 SSE 数据（generate 路由下发用） */
export const encodeSseFrame = (payload: unknown): string => `data: ${JSON.stringify(payload)}\n\n`;

/** 工具活动帧载荷（生成循环内模型发起的库内查询） */
export type ToolEvent = { phase: "call" | "result" | "error"; name: string; detail?: string };

/** parked 帧载荷：模型调用了 ask_user，运行已暂停（快照落草稿库），等待用户回答后续跑 */
export type ParkedInfo = {
  runKey: string;
  questions: { question: string; options: string[]; multiSelect?: boolean }[];
};

export type StatementStreamHandlers = {
  /** 模型思考流增量 */
  onReasoning?: (delta: string) => void;
  /** 正文增量 */
  onText?: (delta: string) => void;
  /** 工具调用活动（执行记录用） */
  onTool?: (ev: ToolEvent) => void;
  /** ask_user 调用：本轮已暂停，等待回答 */
  onParked?: (info: ParkedInfo) => void;
  /** write_doc 入参 JSON 增量（邮件区直播写入用，客户端增量还原 content） */
  onDocDelta?: (delta: string) => void;
  /** write_doc 调用完成：完整正文（权威值，覆盖增量渲染） */
  onDoc?: (content: string) => void;
  /** 流结束；factsExtra = 本轮工具取回内容的快照（事实锁已溯源基线） */
  onDone?: (factsExtra?: string) => void;
};

/** 流的结束方式：done = 正常完成；parked = ask_user 暂停（客户端不应走收尾落库）；closed = 流被提前关闭 */
export type StreamEnd = "done" | "parked" | "closed";

/** 发起生成请求并按帧分发事件；HTTP 错误、网络错误与流内 error 事件都以异常抛出。
 *  signal = 客户端终止（流式中点停止方块）；主动 abort 静默返回 "closed"，由调用方按中止收尾。
 *  返回结束方式——parked 时调用方必须跳过「完成落库」（运行已暂停在快照上，等待回答续跑） */
export async function streamStatement(body: unknown, handlers: StatementStreamHandlers, signal?: AbortSignal): Promise<StreamEnd> {
  const res = await fetch("/api/statement/generate", {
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

/** 逐帧读取与分发（AbortError 由上层按主动终止处理） */
async function readFrames(reader: ReadableStreamDefaultReader<Uint8Array>, handlers: StatementStreamHandlers): Promise<StreamEnd> {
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
      let ev: {
        type?: string;
        delta?: string;
        message?: string;
        phase?: string;
        name?: string;
        detail?: string;
        factsExtra?: string;
        runKey?: string;
        questions?: unknown;
        content?: string;
      };
      try {
        ev = JSON.parse(frame.slice(6));
      } catch {
        continue;
      }
      if (ev.type === "reasoning" && typeof ev.delta === "string") handlers.onReasoning?.(ev.delta);
      else if (ev.type === "text" && typeof ev.delta === "string") handlers.onText?.(ev.delta);
      else if (ev.type === "tool" && ev.name && (ev.phase === "call" || ev.phase === "result" || ev.phase === "error"))
        handlers.onTool?.({ phase: ev.phase, name: ev.name, detail: ev.detail });
      else if (ev.type === "doc-delta" && typeof ev.delta === "string") handlers.onDocDelta?.(ev.delta);
      else if (ev.type === "doc" && typeof ev.content === "string") handlers.onDoc?.(ev.content);
      else if (ev.type === "parked" && typeof ev.runKey === "string" && Array.isArray(ev.questions)) {
        handlers.onParked?.({
          runKey: ev.runKey,
          questions: (ev.questions as unknown[]).slice(0, 3).map((q) => {
            const o = q as { question?: unknown; options?: unknown; multiSelect?: unknown };
            return {
              question: typeof o.question === "string" ? o.question : "",
              options: Array.isArray(o.options) ? (o.options as unknown[]).filter((x): x is string => typeof x === "string").slice(0, 4) : [],
              multiSelect: o.multiSelect === true,
            };
          }),
        });
        return "parked";
      } else if (ev.type === "error") throw new Error(ev.message || "生成失败");
      else if (ev.type === "done") {
        handlers.onDone?.(typeof ev.factsExtra === "string" ? ev.factsExtra : undefined);
        return "done";
      }
    }
  }
  return "closed";
}
