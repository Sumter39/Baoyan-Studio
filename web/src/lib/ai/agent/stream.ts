import "server-only";

import { streamText, type LanguageModel, type ModelMessage, type Tool } from "ai";
import type { AiFeature } from "@/lib/ai/features";
import type { ArtifactToolId } from "@/lib/ai/tool-meta";
import { createTool } from "@/lib/ai/tools";
import type { SessionAttachmentView } from "@/lib/ai/session-attachments";
import { recordAiUsage } from "@/lib/ai/usage";
import { encodeSseFrame, type DonePayload } from "@/lib/ai/agent/protocol";
import { broadcastFrame, endRun, getRun, removeRun, startRun, updateRun, type RunFrame } from "@/lib/ai/agent/runs";
import { execFromFrames, type ExecEntry, type PendingQuestion, type ThoughtSeg } from "@/lib/ai/agent/types";
import { getDraft, putDraft } from "@/lib/drafts";

export const maxAgentDuration = 120;

/** 运行快照：暂停在 ask_user / 编辑态门禁上的可续跑状态，存服务端草稿库（与用户草稿同款跨重启语义）。
 *  baseMessages 以已完成轮次收尾；ask 续跑 = 追加工具结果后发起全新调用，write-gate 续跑 = 追加一条
 *  「已保存并退出编辑」的用户消息——模型无状态，感知不到停了多久。 */
export type AgentSnapshot = {
  kind: "ask" | "write-gate";
  baseMessages: ModelMessage[];
  /** 已累计思考分段（前端恢复显示用；链式续跑时逐段续接；ms = 该段思考墙钟时长） */
  thoughtSegs: { text: string; ms?: number }[];
  /** 已发出的工具帧序列（前端恢复执行记录用） */
  frames: { type: "tool"; phase: "call" | "result" | "error"; name: string; detail?: string; at: string }[];
  /** 暂停前本步已发正文（ask：并入重建对话；write-gate：丢弃，续跑重新生成） */
  textAcc: string;
  /** kind=ask 时的待答调用（续跑要按 toolCallId 注入工具结果） */
  pendingAsk?: { toolCallId: string; questions: PendingQuestion[] };
};

export type AgentFinalizeInput = {
  /** 显式停止（runs 端点掐断；服务端按中止收尾落库） */
  stopped: boolean;
  /** 思考分段终值（含续跑前缀） */
  segs: ThoughtSeg[];
  /** 对话区说明文本 */
  text: string;
  /** 执行记录（帧序列转换；续跑轮含快照前缀帧） */
  exec: ExecEntry[];
  /** 数据工具取回内容的累计（事实锁/溯源基线；工件工具不进） */
  factsExtra: string;
  /** 工件工具最近一次完整入参 content（null = 本轮没写） */
  artifact: string | null;
};

type AgentStreamOptions = {
  feature: AiFeature;
  model: { id: string; model: LanguageModel };
  /** 用量统计附加维度（场景/章节等） */
  usageMeta?: Record<string, unknown>;
  system: string;
  /** 本轮起始对话（新指令轮由 route 组装；续跑轮由快照重建） */
  messages: ModelMessage[];
  /** 数据只读工具池（不含 ask_user 与工件写入工具） */
  tools?: Record<string, Tool>;
  /** 工件写入工具：对话区之外的正文通道（write_doc / write_chapter），content 全量覆盖 */
  artifact?: {
    name: ArtifactToolId;
    description: string;
    contentDescription?: string;
    /** 执行记录里的字数口径（writer 对 HTML 剥标签计字；缺省按原文长度） */
    charCount?: (content: string) => number;
  };
  /** 发起请求时用户处于编辑态：工件写入前暂停等待用户确认保存并退出（编辑态门禁） */
  gateOnArtifact?: boolean;
  /** 续跑：读草稿库快照（ask 注入工具结果；write-gate 注入确认用户消息） */
  resume?: { runKey: string; answer?: string } | null;
  /** 草稿库快照 key（新指令轮 putDraft 用；续跑轮取 resume.runKey） */
  snapshotKey: string;
  /** 运行注册表 key（/api/ai/runs 查询与停止用） */
  runId: string;
  /** 观战快照的显示上下文（writer 场景名 / 课程章节标题） */
  label: string;
  /** 会话 id：route 先确保行已存在（新建或校验），start 帧回传给客户端 */
  sessionId: number;
  /** 独立对话线程 id（课程会话；随 start/parked/done 与运行快照下发） */
  threadId?: number;
  /** 本轮用户指令随快照下发（观战端先同步气泡）；续跑轮不传。threadId = 指令落库的对话线程 */
  pendingUser?: { content: string; at: string; threadId?: number } | null;
  /** 会话附件（upsert/摘除/压缩后的终值随 start 帧下发，发起窗口同步附件栏与移除提示） */
  sessionAttachments?: { list: SessionAttachmentView[]; notices: string[] } | null;
  /** 挂起时的落库钩子（writer：已写正文则先落内容节点）；缺省不落 */
  onParked?: (input: { artifact: string | null; factsExtra: string }) => Promise<void>;
  /** 收尾落库回调（done/stopped 各一次）；返回值并入 done 帧 */
  finalize: (input: AgentFinalizeInput) => Promise<Record<string, unknown> | void>;
};

/** Agent 生成循环（服务端骨架）：standard messages + 只读工具 + ask_user + 工件写入工具，
 *  SSE 帧下发、运行注册表同步、ask_user/编辑态门禁暂停快照、终态由 finalize 落库、停止走 runs 端点。
 *  并发防护（同会话已有运行中生成）由调用方先查 getRun 拒绝。 */
export function runAgentStream(opts: AgentStreamOptions): Response {
  // —— 续跑：读运行快照，重建对话前缀（body 的 instruction/messages 不参与模型对话） ——
  const resume = opts.resume ?? null;
  let startMessages: ModelMessage[];
  /** 之前各次暂停已累计的思考分段（链式续跑时续接进新快照，跨刷新不丢段） */
  let carriedSegs: { text: string; ms?: number }[] = [];
  /** 之前各次暂停已发出的工具帧（续跑后随本轮新帧一起转执行记录，问答/门禁条目不丢） */
  let carriedFrames: AgentSnapshot["frames"] = [];
  if (resume) {
    const snap = getDraft(resume.runKey)?.data as AgentSnapshot | undefined;
    if (!snap || (snap.kind !== "ask" && snap.kind !== "write-gate")) {
      return Response.json({ ok: false, error: "没有找到待继续的运行（可能已放弃）" }, { status: 400 });
    }
    carriedSegs = snap.thoughtSegs ?? [];
    carriedFrames = snap.frames ?? [];
    if (snap.kind === "ask" && snap.pendingAsk && typeof resume.answer === "string") {
      startMessages = [
        ...snap.baseMessages,
        {
          role: "tool",
          content: [
            {
              type: "tool-result",
              toolCallId: snap.pendingAsk.toolCallId,
              toolName: "ask_user",
              output: { type: "text", value: resume.answer.trim().slice(0, 2_000) },
            },
          ],
        },
      ];
    } else {
      // write-gate 续跑：用户已保存并退出编辑模式，作为用户消息通告后模型重新生成写入
      startMessages = [...snap.baseMessages, { role: "user", content: "（用户已保存并退出编辑模式，请继续）" }];
    }
  } else {
    startMessages = opts.messages;
  }

  // 视觉兜底：本轮带图片输入而请求报错时，大概率是模型不支持视觉，错误文案里点破
  const hasImageParts = startMessages.some(
    (m) => Array.isArray(m.content) && m.content.some((p) => (p as { type?: string })?.type === "image"),
  );
  const visionHint = hasImageParts
    ? "（本轮包含图片输入：若当前模型不支持视觉，请移除图片附件或到「模型管理」换支持视觉的模型）"
    : "";

  // —— 每轮运行状态：思考/正文/工具流累计（ask 快照、事实快照、运行注册表都用） ——
  let thoughtAcc = "";
  /** 本段思考的墙钟计时：首条 reasoning delta 起表，正文/工具调用开始即停表（快照恢复后仍能显示真实秒数） */
  let thoughtStartAt: number | null = null;
  let segMs: number | null = null;
  let textAcc = "";
  let factsExtra = "";
  /** 工具调用流：call 入列、result/error 回填；重建对话时按序成对还原（ask_user 无结果，回合在此暂停） */
  const toolFlow: { call: { toolCallId: string; toolName: string; input: unknown; at: string }; output?: string }[] = [];
  const runFrames: RunFrame[] = [...carriedFrames];
  /** 工件工具最近一次完整正文（null = 本轮还没写过） */
  let lastArtifact: string | null = null;
  const abortCtrl = new AbortController();
  const inputNames = new Map<string, string>();
  let parkedSnapshot: AgentSnapshot | null = null;
  const snapshotKey = resume?.runKey ?? opts.snapshotKey;

  startRun({
    key: opts.runId,
    feature: opts.feature,
    label: opts.label,
    sessionId: opts.sessionId,
    threadId: opts.threadId,
    phase: "running",
    thought: "",
    carriedSegs,
    segMs: null,
    text: "",
    frames: runFrames,
    artifact: null,
    pendingUser: opts.pendingUser ?? undefined,
    ctrl: abortCtrl,
  });

  const askUserTool = createTool("ask_user", {
    ask: {
      execute: async ({ questions }, { toolCallId }) => {
        // 重建对话前缀：起始消息 + 已完成的工具调用/结果对 + 本步已发文本 + 本次 ask 调用
        const base: ModelMessage[] = [...startMessages];
        for (const f of toolFlow) {
          if (f.output === undefined) continue;
          base.push({ role: "assistant", content: [{ type: "tool-call", toolCallId: f.call.toolCallId, toolName: f.call.toolName, input: f.call.input }] });
          base.push({ role: "tool", content: [{ type: "tool-result", toolCallId: f.call.toolCallId, toolName: f.call.toolName, output: { type: "text", value: f.output } }] });
        }
        const content: Array<{ type: "text"; text: string } | { type: "tool-call"; toolCallId: string; toolName: string; input: unknown }> = [];
        if (textAcc.trim()) content.push({ type: "text", text: textAcc });
        content.push({ type: "tool-call", toolCallId, toolName: "ask_user", input: { questions } });
        base.push({ role: "assistant", content });

        const frames = [
          ...toolFlow
            .filter((f) => f.output !== undefined)
            .flatMap((f) => [
              { type: "tool" as const, phase: "call" as const, name: f.call.toolName, detail: JSON.stringify(f.call.input ?? {}).slice(0, 120), at: f.call.at },
              { type: "tool" as const, phase: "result" as const, name: f.call.toolName, detail: String(f.output!.length), at: f.call.at },
            ]),
          // ask_user 的 call 也进快照：跨刷新恢复执行记录时询问条目必须存在（结果在续跑后由客户端回填）
          { type: "tool" as const, phase: "call" as const, name: "ask_user", detail: JSON.stringify({ questions }).slice(0, 120), at: new Date().toISOString() },
        ];
        parkedSnapshot = {
          kind: "ask",
          baseMessages: base,
          thoughtSegs: [
            ...carriedSegs,
            ...(thoughtAcc.trim()
              ? [{ text: thoughtAcc, ms: thoughtStartAt !== null ? (segMs ?? Date.now() - thoughtStartAt) : undefined }]
              : []),
          ],
          frames,
          textAcc,
          pendingAsk: {
            toolCallId,
            questions: questions.slice(0, 3).map((q) => ({
              question: q.question,
              options: (q.options ?? []).slice(0, 4),
              multiSelect: q.multiSelect === true,
            })),
          },
        };
        putDraft(snapshotKey, parkedSnapshot, []);
        // 不回答就不继续：没有超时与兜底，状态停在快照上；「停止生成」是唯一退出手段
        updateRun(opts.runId, { phase: "parked", parked: { kind: "ask", questions: parkedSnapshot.pendingAsk!.questions } });
        abortCtrl.abort();
        return "已向用户提问，等待回答。";
      },
    },
  });

  // 工件区唯一的正文写入通道：content 传完整新版正文；入参以 JSON 增量流式下发（前端据此直播写入过程），
  // 不进事实快照（它的返回值不是事实数据）；实际落库由 finalize 在终态统一处理
  const artifactTool = opts.artifact
    ? createTool(opts.artifact.name, { artifact: opts.artifact })
    : null;

  const { id: modelId, model } = opts.model;
  let callStart = Date.now();
  let callNumber = 0;
  let callInFlight = false;

  // 停机规则：配额按动作算——同一工具累计 >6 次停（死循环探测器，正常流程碰不到线）；
  // 总步数 >15 停（成本兜底，每步都是一次全上下文往返计费）。
  // stepCountIs(6) 的整轮一刀切会腰斩「逐个取 4 份附件」这类合法多步流程，故改谓词。
  const stopWhen = ({ steps }: { steps: { toolCalls?: { toolName?: string }[] }[] }) => {
    if (steps.length > 15) return true;
    const counts = new Map<string, number>();
    for (const s of steps) for (const c of s.toolCalls ?? []) counts.set(c.toolName ?? "?", (counts.get(c.toolName ?? "?") ?? 0) + 1);
    return [...counts.values()].some((n) => n > 6);
  };

  const result = streamText({
    model,
    // ai v7：系统位走 instructions（messages 里不允许 system 消息）
    instructions: opts.system,
    messages: startMessages,
    tools: {
      ...(opts.tools ?? {}),
      ask_user: askUserTool,
      ...(artifactTool ? { [opts.artifact!.name]: artifactTool } : {}),
    },
    stopWhen,
    abortSignal: abortCtrl.signal,
    // 每次模型响应结束即记账：整轮结束回调在停止/挂起时不触发，多步汇总还会丢掉 raw 总量。
    onLanguageModelCallStart: () => {
      callStart = Date.now();
      callNumber += 1;
      callInFlight = true;
    },
    onLanguageModelCallEnd: async ({ usage }) => {
      callInFlight = false;
      await recordAiUsage({
        feature: opts.feature,
        model: modelId,
        usage,
        durationMs: Date.now() - callStart,
        meta: { ...opts.usageMeta, agentStep: callNumber },
      });
    },
  });

  // 自定义 SSE：思考流与正文流分事件下发（toTextStreamResponse 只导出正文，思考会被丢弃）；
  // 工具调用/结果转成 tool 帧供执行记录展示，done 帧带 finalize 的额外字段（factsExtra/docId 等）；
  // ask_user / 编辑态门禁触发时快照已落草稿库，发 parked 帧后结束（客户端渲染对应卡）
  const encoder = new TextEncoder();
  const charCount = opts.artifact?.charCount ?? ((s: string) => s.length);
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (payload: unknown) => {
        // 每帧顺手把累积同步进运行注册表（观战端快照直播的数据源），并广播给全部观战订阅者
        updateRun(opts.runId, { thought: thoughtAcc, text: textAcc, segMs, artifact: lastArtifact });
        broadcastFrame(opts.runId, payload);
        try {
          controller.enqueue(encoder.encode(encodeSseFrame(payload)));
        } catch {
          // 客户端已断开（页面刷新/关闭/网络断）：生成照跑，终局由服务端落库
        }
      };
      let errorFlag = false;
      // 起手先通告会话 id：行已在 route 里建好/校验过，客户端立刻采纳——终止/观战从此帧起即有正确目标；
      // 会话附件终值（upsert/摘除/压缩后）随帧下发，发起窗口同步附件栏并逐条 toast 移除提示
      send({ type: "start", id: opts.sessionId, ...(opts.threadId != null ? { threadId: opts.threadId } : {}), ...(opts.sessionAttachments ? { atts: opts.sessionAttachments.list, attNotices: opts.sessionAttachments.notices } : {}) });
      try {
        for await (const part of result.fullStream) {
          if (part.type === "reasoning-delta") {
            if (thoughtStartAt === null) thoughtStartAt = Date.now();
            thoughtAcc += part.text;
            send({ type: "reasoning", delta: part.text });
          } else if (part.type === "text-delta") {
            if (segMs === null && thoughtStartAt !== null) segMs = Date.now() - thoughtStartAt;
            textAcc += part.text;
            send({ type: "text", delta: part.text });
          } else if (part.type === "tool-input-start") {
            inputNames.set(part.id, part.toolName);
            // 编辑态门禁：工件写入前暂停，等用户保存并退出编辑模式（快照落草稿库，续跑重新生成写入）
            if (opts.gateOnArtifact && opts.artifact && part.toolName === opts.artifact.name) {
              const base: ModelMessage[] = [...startMessages];
              for (const f of toolFlow) {
                if (f.output === undefined) continue;
                base.push({ role: "assistant", content: [{ type: "tool-call", toolCallId: f.call.toolCallId, toolName: f.call.toolName, input: f.call.input }] });
                base.push({ role: "tool", content: [{ type: "tool-result", toolCallId: f.call.toolCallId, toolName: f.call.toolName, output: { type: "text", value: f.output } }] });
              }
              parkedSnapshot = {
                kind: "write-gate",
                baseMessages: base,
                thoughtSegs: [
                  ...carriedSegs,
                  ...(thoughtAcc.trim()
                    ? [{ text: thoughtAcc, ms: thoughtStartAt !== null ? (segMs ?? Date.now() - thoughtStartAt) : undefined }]
                    : []),
                ],
                frames: [
                  ...carriedFrames,
                  ...toolFlow
                    .filter((f) => f.output !== undefined)
                    .flatMap((f) => [
                      { type: "tool" as const, phase: "call" as const, name: f.call.toolName, detail: JSON.stringify(f.call.input ?? {}).slice(0, 120), at: f.call.at },
                      { type: "tool" as const, phase: "result" as const, name: f.call.toolName, detail: String(f.output!.length), at: f.call.at },
                    ]),
                ],
                textAcc: "",
              };
              putDraft(snapshotKey, parkedSnapshot, []);
              updateRun(opts.runId, { phase: "parked", parked: { kind: "write-gate" } });
              abortCtrl.abort();
            }
          } else if (part.type === "tool-input-delta") {
            // 工件的入参以 JSON 增量流式下发，前端据此在正文区直播写入过程
            if (opts.artifact && inputNames.get(part.id) === opts.artifact.name) send({ type: "artifact-delta", delta: part.delta });
          } else if (part.type === "tool-call") {
            if (segMs === null && thoughtStartAt !== null) segMs = Date.now() - thoughtStartAt;
            const at = new Date().toISOString();
            toolFlow.push({ call: { toolCallId: part.toolCallId, toolName: part.toolName, input: part.input, at } });
            runFrames.push({ phase: "call", name: part.toolName, detail: JSON.stringify(part.input ?? {}).slice(0, 120), at });
            send({ type: "tool", phase: "call", name: part.toolName, detail: JSON.stringify(part.input ?? {}).slice(0, 120) });
            if (opts.artifact && part.toolName === opts.artifact.name) {
              const content = (part.input as { content?: string } | undefined)?.content ?? "";
              lastArtifact = content;
              send({ type: "artifact", content });
            }
          } else if (part.type === "tool-result") {
            const out = typeof part.output === "string" ? part.output : JSON.stringify(part.output ?? "");
            const f = [...toolFlow].reverse().find((x) => x.call.toolCallId === part.toolCallId && x.output === undefined);
            if (f) f.output = out;
            if (opts.artifact && part.toolName === opts.artifact.name) {
              const content = (f?.call.input as { content?: string } | undefined)?.content ?? "";
              lastArtifact = content || lastArtifact;
              runFrames.push({ phase: "result", name: part.toolName, detail: String(charCount(content)), at: new Date().toISOString() });
              send({ type: "tool", phase: "result", name: part.toolName, detail: String(charCount(content)) });
            } else if (part.toolName === "generate_quiz_questions") {
              // 出题的执行记录结果就是 execute 返回话术本身（「已生成 N 题…」），不能按查询类显示字符数
              factsExtra += `${out}\n`;
              runFrames.push({ phase: "result", name: part.toolName, detail: out, at: new Date().toISOString() });
              send({ type: "tool", phase: "result", name: part.toolName, detail: out });
            } else if (part.toolName !== "ask_user" && part.toolName !== "read_attachment") {
              // read_attachment 的附件正文是素材不是事实，不进事实快照（与 ask_user 同列排除）
              factsExtra += `${out}\n`;
              runFrames.push({ phase: "result", name: part.toolName, detail: String(out.length), at: new Date().toISOString() });
              send({ type: "tool", phase: "result", name: part.toolName, detail: String(out.length) });
            }
          } else if (part.type === "tool-error") {
            const f = [...toolFlow].reverse().find((x) => x.call.toolCallId === part.toolCallId && x.output === undefined);
            if (f) f.output = `（工具出错）${String(part.error).slice(0, 120)}`;
            runFrames.push({ phase: "error", name: part.toolName, detail: String(part.error).slice(0, 160), at: new Date().toISOString() });
            send({ type: "tool", phase: "error", name: part.toolName, detail: String(part.error).slice(0, 160) });
          } else if (part.type === "error") {
            if (!parkedSnapshot && !(abortCtrl.signal.aborted && !parkedSnapshot)) {
              errorFlag = true;
              send({
                type: "error",
                message: (part.error instanceof Error ? part.error.message : String(part.error)) + visionHint,
              });
            }
          } else if (part.type === "abort") {
            // 主动中止（ask_user 暂停 / 编辑态门禁 / 显式停止）：收尾在循环外按 parked/stopped 分流
          }
        }
      } catch (e) {
        // abort 在 ask_user execute / 门禁里触发属预期路径；显式停止（runs 端点）也不发 error——服务端会按中止收尾落库
        const stoppedAbort = abortCtrl.signal.aborted && !parkedSnapshot;
        if (!parkedSnapshot && !stoppedAbort) {
          errorFlag = true;
          send({ type: "error", message: (e instanceof Error ? e.message : String(e)) + visionHint });
        }
      }

      // 当前请求中途断开可能收不到终端 usage，保留调用并标记未回报，不能假装消耗为 0。
      if (callInFlight) {
        await recordAiUsage({
          feature: opts.feature,
          model: modelId,
          durationMs: Date.now() - callStart,
          meta: { ...opts.usageMeta, agentStep: callNumber },
        });
      }

      try {
        if (parkedSnapshot) {
          // parked：对话轮无产出不落消息；工件已写过则交给功能的挂起钩子（writer 先落内容节点）
          await opts.onParked?.({ artifact: lastArtifact, factsExtra });
          endRun(opts.runId, "parked", { parked: { kind: parkedSnapshot.kind, questions: parkedSnapshot.pendingAsk?.questions } });
          send({
            type: "parked",
            runKey: snapshotKey,
            kind: parkedSnapshot.kind,
            questions: parkedSnapshot.pendingAsk?.questions,
            id: opts.sessionId,
            ...(opts.threadId != null ? { threadId: opts.threadId } : {}),
          });
        } else if (errorFlag) {
          removeRun(opts.runId);
        } else {
          const stopped = abortCtrl.signal.aborted;
          const segs = [
            ...carriedSegs,
            ...(thoughtAcc.trim()
              ? [{ text: thoughtAcc, ms: Math.max(1000, segMs ?? (thoughtStartAt !== null ? Date.now() - thoughtStartAt : 0)) }]
              : []),
          ];
          const exec = execFromFrames(runFrames);
          // 续跑轮的快照前缀帧含 ask 条目（无结果）：作答文本回填，落库的执行记录与客户端一致
          if (resume && typeof resume.answer === "string") {
            for (const e of exec) {
              if (e.kind === "ask" && !e.out) e.out = `已回答：${resume.answer.trim().slice(0, 500)}`;
            }
          }
          const extra = (await opts.finalize({ stopped, segs, text: textAcc, exec, factsExtra, artifact: lastArtifact })) ?? {};
          endRun(opts.runId, stopped ? "stopped" : "done");
          const payload: DonePayload = { ...extra, stopped, ...(opts.threadId != null ? { threadId: opts.threadId } : {}) };
          send({ type: "done", ...payload });
          removeRun(opts.runId);
        }
      } catch (e) {
        // 落库失败不吞帧：照常发 done 让界面收尾，错误进日志（此刻正文只存在于本轮对话，刷新即失——需人工排查）
        console.error(`[${opts.feature} agent] 服务端落库失败`, e);
        if (!parkedSnapshot) send({ type: "done", stopped: abortCtrl.signal.aborted });
        removeRun(opts.runId);
      }
      try {
        controller.close();
      } catch {
        // 客户端已断开：流已取消，close 无效属预期
      }
    },
    // 连接断开（页面刷新/关闭/网络断）不终止生成：任务归服务端（ZCode 语义），终局由服务端落库；
    // 停止只走显式端点 POST /api/ai/runs?action=stop
    cancel() {},
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}

/** 并发防护：同会话已有运行中的生成（观战窗口/双开）一律拒绝；parked 不拦（编辑重发的逃生门） */
export function agentRunConflict(runId: string): Response | null {
  const active = getRun(runId);
  if (active?.phase === "running") {
    return Response.json({ ok: false, error: "该会话正在其它窗口生成中，请稍后再试" }, { status: 409 });
  }
  return null;
}
