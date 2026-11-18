import { streamText, stepCountIs, tool, type ModelMessage } from "ai";
import { z } from "zod";
import { AI_PROMPTS, buildSystemPrompt, buildToolSection } from "@/lib/ai-prompts";
import { modelForFeature } from "@/lib/ai";
import { recordAiUsage } from "@/lib/ai-usage";
import { buildStatementContext } from "@/features/writer/statement-server";
import { resolveTools } from "@/lib/ai-tools";
import { encodeSseFrame } from "@/features/writer/statement-stream";
import { execFromFrames } from "@/lib/statement";
import { diffDocBlocksServer, statementWords } from "@/features/writer/doc-diff";
import { broadcastFrame, endRun, getRun, removeRun, startRun, updateRun, type RunFrame } from "@/features/writer/statement-runs";
import { getDraft, putDraft } from "@/features/writer/drafts";
import { prisma } from "@/lib/prisma";

export const maxDuration = 120;

type ChatMsg = { role: "user" | "assistant"; content: string };

/** 落库对话轮（客户端 ChatMsg 的服务端镜像，字段按 persistDraft 口径：assistant 正文走 note，content 留空） */
type PersistMsg = {
  role: "user" | "assistant" | "system";
  at: string;
  content: string;
  note?: string;
  action?: string;
  exec?: ReturnType<typeof execFromFrames>;
  thoughtSegs?: { text: string; ms?: number }[];
};

/** 对话历史注入上限：最近 10 条（assistant 为完整正文，量可控） */
const HISTORY_MAX = 10;
const HISTORY_MSG_MAX = 6_000;

/** 运行快照：暂停在 ask_user 上的可续跑状态，存服务端草稿库（与用户草稿同款跨重启语义）。
 *  baseMessages 以 assistant 的 ask_user 工具调用收尾；续跑 = 追加 tool 结果后发起全新调用（模型无状态，感知不到停了多久）。 */
type AskSnapshot = {
  scene: string;
  baseMessages: ModelMessage[];
  /** 已累计思考分段（前端恢复显示用；链式追问时逐段续接；ms = 该段思考墙钟时长） */
  thoughtSegs: { text: string; ms?: number }[];
  /** 已发出的工具帧序列（前端恢复执行记录用） */
  frames: { type: "tool"; phase: "call" | "result" | "error"; name: string; detail?: string }[];
  /** 暂停前本步已发正文（对话重建用） */
  textAcc: string;
  pendingAsk: { toolCallId: string; questions: { question: string; options: string[]; multiSelect: boolean }[] };
};

/** 本轮落库的事实 JSON（persistDraft 同口径：勾选=展示范围、锁基线快照、场景参数） */
function factsJson(body: Record<string, unknown>, toolFacts: string): string {
  const ints = (v: unknown) => (Array.isArray(v) ? v.filter((n) => Number.isInteger(n)) : []);
  return JSON.stringify({
    expIds: ints(body.expIds),
    awdIds: ints(body.awdIds),
    mailIds: ints(body.mailIds),
    ...(Number(body.majorId ?? 0) ? { majorId: Number(body.majorId) } : {}),
    approved: ints(body.approved),
    toolFacts,
    duration: typeof body.duration === "string" ? body.duration : "",
    language: typeof body.language === "string" ? body.language : "中文",
    role: typeof body.role === "string" ? body.role : "",
    recommender: typeof body.recommender === "string" ? body.recommender : "",
    recommenderTitle: typeof body.recommenderTitle === "string" ? body.recommenderTitle : "",
    level: typeof body.level === "string" ? body.level : "",
  });
}

/** 生成轮落库：docs POST 保存语义的服务端镜像（无 HEAD 内容不变只同步消息；有变化记 chat 节点；新稿首个非空正文 = init 节点）。
 *  patch 用 diffDocBlocksServer 计算（服务端无 DOM，受约束 HTML 正则切块，粒度与客户端一致） */
async function persistRound(args: {
  docId: number;
  scene: string;
  title: string;
  messages: PersistMsg[];
  content: string;
  facts: string;
  advisorId: number | null;
  targetId: number | null;
}): Promise<number> {
  const { docId, scene, title, messages, content, facts, advisorId, targetId } = args;
  const messageIndex = messages.slice(-40).length - 1;

  const createDoc = async (): Promise<number> => {
    const row = await prisma.statementDoc.create({
      data: { scene, title, content, facts, messages: JSON.stringify(messages.slice(-40)), advisorId, targetId, lastAction: "chat" },
    });
    // 首个非空正文 = 初始快照（无父版，无 diff）；关联生成这版的首条回复，图谱上初始节点据此显示生成指令
    if (content.trim()) {
      const assistantIdx = messages.findIndex((m) => m.role === "assistant");
      const commit = await prisma.statementCommit.create({
        data: { docId: row.id, action: "init", content, words: statementWords(content), messageIndex: assistantIdx >= 0 ? assistantIdx : null },
      });
      await prisma.statementDoc.update({ where: { id: row.id }, data: { headId: commit.id } });
    }
    return row.id;
  };

  if (!docId) return createDoc();
  const old = await prisma.statementDoc.findUnique({ where: { id: docId } });
  if (!old) return createDoc();
  let headId = old.headId;
  if (old.content !== content) {
    const head = old.headId ? await prisma.statementCommit.findUnique({ where: { id: old.headId } }) : null;
    const hunks = head ? diffDocBlocksServer(head.content, content) : [];
    const commit = await prisma.statementCommit.create({
      data: {
        docId,
        parentId: old.headId,
        action: "chat",
        content,
        patch: JSON.stringify(hunks),
        additions: hunks.filter((h) => h.type === "add").length,
        deletions: hunks.filter((h) => h.type === "del").length,
        words: statementWords(content),
        messageIndex: messageIndex >= 0 ? messageIndex : null,
      },
    });
    headId = commit.id;
  }
  const row = await prisma.statementDoc.update({
    where: { id: docId },
    data: { scene, title, content, headId, facts, messages: JSON.stringify(messages.slice(-40)), advisorId, targetId, lastAction: "chat", archivedAt: null },
  });
  return row.id;
}

/** 文书生成（流式）：标准 messages 架构——system 位 = AI 中心场景模板 + 对话规则 + 输出格式/排版约束，
 *  历史按原生 user/assistant 轮次传递，最后一条 user = 当前稿 + 引用 + 附件 + 本轮指令。
 *  - 意图不清 → 模型调用 ask_user 工具：快照落草稿库后 abort 结束本轮，前端渲染待答表单；
 *    用户回答后带 resume 再次请求，重建对话前缀 + 工具结果续跑同一回合（答案永远不成为用户气泡）。
 *  - 任务归宿主（ZCode 同构）：每帧顺手累积进运行注册表（/api/statement/runs 可查快照续看直播），
 *    连接断开不终止生成；流结束由服务端落库（发起方客户端只负责界面），显式停止走 runs 端点。 */
export async function POST(req: Request) {
  const mf = await modelForFeature("statement-doc");
  if (!mf) {
    return Response.json(
      { ok: false, error: "「AI 文书」未分配模型，请到「模型管理 · 模型指派」选择" },
      { status: 400 },
    );
  }
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return Response.json({ ok: false, error: "请求体解析失败" }, { status: 400 });

  let ctx;
  try {
    ctx = await buildStatementContext(body);
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }

  const meta = AI_PROMPTS.find((p) => p.id === `statement-${ctx.scene}`);
  if (!meta) return Response.json({ ok: false, error: "未知场景" }, { status: 400 });

  const bodyToolFacts = typeof body.toolFacts === "string" ? body.toolFacts : "";
  const currentContent = typeof body.current === "string" ? body.current : "";
  const title = typeof body.title === "string" ? body.title.slice(0, 120) : "";
  const advisorId = Number(body.advisorId ?? 0) || null;
  const targetId = Number(body.targetId ?? 0) || null;
  const bodyMsgs: PersistMsg[] = (Array.isArray(body.messages) ? body.messages : []).filter(
    (m: unknown): m is PersistMsg =>
      !!m && typeof m === "object" && typeof (m as PersistMsg).at === "string" && typeof (m as PersistMsg).content === "string" && ["user", "assistant", "system"].includes((m as PersistMsg).role),
  );

  // —— 续跑模式：读运行快照，重建对话前缀 + ask_user 工具结果（body 的 instruction/messages 不参与模型对话） ——
  const resume = (body.resume ?? null) as { runKey?: string; answer?: string } | null;
  let startMessages: ModelMessage[];
  /** 之前各次暂停已累计的思考分段（链式追问时续接进新快照，跨刷新不丢段） */
  let carriedSegs: { text: string; ms?: number }[] = [];
  /** 落库用的对话前缀：新指令轮 = body.messages + 本轮 user 消息；续跑轮 = body.messages（指令已在其中） */
  let uiMessages: PersistMsg[];
  let docId = Number(body.docId ?? 0) || 0;
  if (resume?.runKey && typeof resume.answer === "string") {
    const snap = getDraft(resume.runKey)?.data as AskSnapshot | undefined;
    if (!snap || snap.scene !== ctx.scene || !snap.pendingAsk) {
      return Response.json({ ok: false, error: "没有找到待回答的询问（可能已放弃）" }, { status: 400 });
    }
    carriedSegs = snap.thoughtSegs ?? [];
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
    uiMessages = bodyMsgs;
    if (!docId) return Response.json({ ok: false, error: "续跑请求缺少会话 id" }, { status: 400 });
  } else {
    const history: ChatMsg[] = Array.isArray(body.messages)
      ? body.messages
          .filter((m: unknown) => !!m && typeof m === "object" && ((m as ChatMsg).role === "user" || (m as ChatMsg).role === "assistant") && typeof (m as ChatMsg).content === "string")
          .map((m: ChatMsg) => ({ role: m.role, content: m.content.slice(0, HISTORY_MSG_MAX) }))
          .slice(-HISTORY_MAX)
      : [];
    const instruction = typeof body.instruction === "string" ? body.instruction.trim().slice(0, 4_000) : "";
    const docIdForRestore = Number(body.docId ?? 0) || 0;
    // 回退说明：正文恢复过（lastRestoredAt）且晚于最后一轮对话时，防止模型把已撤销的旧意见改回去
    let restoreNotice = "";
    if (docIdForRestore) {
      const docMeta = await prisma.statementDoc.findUnique({ where: { id: docIdForRestore }, select: { lastRestoredAt: true } });
      const rawMsgs = Array.isArray(body.messages) ? body.messages : [];
      const lastMsgAt = rawMsgs.length ? new Date((rawMsgs[rawMsgs.length - 1] as { at?: string })?.at ?? 0).getTime() : 0;
      if (docMeta?.lastRestoredAt && docMeta.lastRestoredAt.getTime() > lastMsgAt) {
        restoreNotice =
          "当前稿曾恢复到更早的版本：恢复之后对话里出现的修改意见一律视为已撤销，不要再把它们应用回来；一切以当前稿与用户本轮指令为准。";
      }
    }
    // 指令携带的附件芯片：名称随指令内嵌（[附件·名称]），清单再汇总一次供模型对齐
    const attachments: { id?: number; name?: string }[] = Array.isArray(body.attachments)
      ? body.attachments.filter((a: unknown) => !!a && typeof (a as { name?: unknown }).name === "string").slice(0, 10)
      : [];
    const quote = typeof body.quote === "string" ? body.quote.trim().slice(0, 8_000) : "";

    const userParts: string[] = [];
    if (currentContent.trim()) userParts.push(`<当前稿>\n${currentContent}\n</当前稿>`);
    if (quote) userParts.push(`<引用内容>\n用户从工作台划选的摘录，附部分摘录的就近上下文（正文摘录的段落号与当前稿一致）：定位与修改以摘录及其段落号为准，附近内容仅供理解上下文：\n${quote}\n</引用内容>`);
    if (attachments.length) {
      userParts.push(
        `<附件引用>\n本轮指令附带以下材料（内容尚未注入，只按名称引用，不得杜撰其具体内容）：\n${attachments
          .map((a) => `- ${String(a.name).slice(0, 80)}`)
          .join("\n")}\n</附件引用>`,
      );
    }
    userParts.push(instruction ? `<用户本轮指令>${instruction}</用户本轮指令>` : "<用户本轮指令>请按上方配置生成完整正文。</用户本轮指令>");
    if (restoreNotice) userParts.push(`<回退说明>${restoreNotice}</回退说明>`);

    startMessages = [...history, { role: "user", content: userParts.join("\n\n") }];
    uiMessages = [...bodyMsgs, { role: "user", at: new Date().toISOString(), content: instruction }];

    // 并发防护：同会话已有运行中的生成（观战窗口/双开）一律拒绝；parked 不拦（编辑重发的逃生门）
    const active = docId ? getRun(docId) : null;
    if (active?.phase === "running") {
      return Response.json({ ok: false, error: "该会话正在其它窗口生成中，请稍后再试" }, { status: 409 });
    }

    // 生成前先落库本轮指令（ask_user 暂停后刷新/退出，指令必须已在库里）：无 id 新建，有 id 只同步对话
    try {
      if (docId) {
        await prisma.statementDoc.update({
          where: { id: docId },
          data: {
            ...(title ? { title } : {}),
            facts: factsJson(body, bodyToolFacts),
            messages: JSON.stringify(uiMessages.slice(-40)),
            advisorId,
            targetId,
            archivedAt: null,
          },
        });
      } else {
        const row = await prisma.statementDoc.create({
          data: {
            scene: ctx.scene,
            title,
            content: currentContent,
            facts: factsJson(body, bodyToolFacts),
            messages: JSON.stringify(uiMessages.slice(-40)),
            advisorId,
            targetId,
            lastAction: "",
          },
        });
        docId = row.id;
      }
    } catch (e) {
      return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
    }
  }

  // 只读工具按场景分配；ask_user 恒可用（控制流工具，不进数据工具池、不受名单约束）
  const enabledTools = await resolveTools(meta.id);
  const toolBlock = buildToolSection([...Object.keys(enabledTools), "ask_user", "write_doc"]);
  const system = buildSystemPrompt(meta.template, ctx.vars, ctx.scene, { toolBlock });

  // —— 每轮运行状态：思考/正文/工具流累计（ask 快照、事实锁快照、运行注册表都用） ——
  let thoughtAcc = "";
  /** 本段思考的墙钟计时：首条 reasoning delta 起表，正文/工具调用开始即停表（快照恢复后仍能显示真实秒数） */
  let thoughtStartAt: number | null = null;
  let segMs: number | null = null;
  let textAcc = "";
  let factsExtra = "";
  /** 工具调用流：call 入列、result/error 回填；重建对话时按序成对还原（ask_user 无结果，回合在此暂停） */
  const toolFlow: { call: { toolCallId: string; toolName: string; input: unknown; at: string }; output?: string }[] = [];
  const runFrames: RunFrame[] = [];
  /** write_doc 最近一次完整正文（null = 本轮还没写过） */
  let lastDoc: string | null = null;
  const abortCtrl = new AbortController();
  const inputNames = new Map<string, string>();
  let parkedSnapshot: AskSnapshot | null = null;
  const runKey = resume?.runKey ?? `statement-run-doc-${docId}`;

  // 新指令轮：本轮用户消息随快照下发（观战端先把气泡同步进对话流，再接思考/正文——ZCode 多端同步同款）
  const lastUserMsg = uiMessages[uiMessages.length - 1];
  const pendingUser = resume
    ? undefined
    : { content: typeof lastUserMsg?.content === "string" ? lastUserMsg.content : "", at: String(lastUserMsg?.at ?? new Date().toISOString()) };

  startRun({ docId, scene: ctx.scene, phase: "running", thought: "", carriedSegs, segMs: null, text: "", frames: runFrames, doc: null, pendingUser, ctrl: abortCtrl });

  const askUserTool = tool({
    description:
      "向用户提问以澄清写作意图。只在意图不清晰、无法动笔或继续时调用；调用后本轮即停并等待回答，不要猜测生成。questions 一次 1~3 题（相关问题可合并一次问）；每题 question 为一句话问题，options 给 2~4 个可选项（给不出合适选项可不传），multiSelect 表示该题可多选。",
    inputSchema: z.object({
      questions: z
        .array(
          z.object({
            question: z.string().describe("一句话问题"),
            options: z.array(z.string().min(1)).max(4).optional().describe("2~4 个可选项，给不出合适选项则不传"),
            multiSelect: z.boolean().optional().describe("该题可多选（默认单选）"),
          }),
        )
        .min(1)
        .max(3)
        .describe("1~3 道待确认问题"),
    }),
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
        scene: ctx.scene,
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
      if (runKey) putDraft(runKey, parkedSnapshot, []);
      // 不回答就不继续：没有超时与兜底，状态停在快照上；「停止生成」是唯一退出手段
      updateRun(docId, { phase: "parked", parked: { questions: parkedSnapshot.pendingAsk.questions } });
      abortCtrl.abort();
      return "已向用户提问，等待回答。";
    },
  });

  // 邮件区唯一的正文写入通道：content 传完整新版正文；入参以 JSON 增量流式下发（前端据此直播写入过程），
  // 不进事实锁快照（它的返回值不是事实数据）
  const writeDocTool = tool({
    description:
      "写入或更新邮件正文（邮件区唯一的正文写入通道）。content 传完整新版正文（受约束 HTML），每次全量覆盖而非差异片段；纯说明性回复不要调用本工具。",
    inputSchema: z.object({
      content: z.string().describe("完整新版正文，受约束 HTML 片段"),
    }),
    execute: async () => "已写入。",
  });

  const { id: modelId, model } = mf;
  const start = Date.now();

  const result = streamText({
    model,
    // ai v7：系统位走 instructions（messages 里不允许 system 消息）
    instructions: system,
    messages: startMessages,
    tools: { ...enabledTools, ask_user: askUserTool, write_doc: writeDocTool },
    stopWhen: stepCountIs(6),
    abortSignal: abortCtrl.signal,
    onFinish: ({ usage }) => {
      void recordAiUsage({
        feature: "statement-doc",
        model: modelId,
        usage,
        durationMs: Date.now() - start,
        meta: { scene: ctx.scene },
      });
    },
  });

  // 自定义 SSE：思考流与正文流分事件下发（toTextStreamResponse 只导出正文，思考会被丢弃）；
  // 工具调用/结果转成 tool 帧供执行记录展示，done 帧带工具取回内容快照（事实锁已溯源基线）+ 落库会话 id；
  // ask_user 触发时快照已落草稿库，发 parked 帧后结束（客户端渲染待答表单）
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (payload: unknown) => {
        // 每帧顺手把累积同步进运行注册表（观战端快照直播的数据源），并广播给全部观战订阅者
        updateRun(docId, { thought: thoughtAcc, text: textAcc, segMs, doc: lastDoc });
        broadcastFrame(docId, payload);
        try {
          controller.enqueue(encoder.encode(encodeSseFrame(payload)));
        } catch {
          // 客户端已断开（页面刷新/关闭/网络断）：生成照跑，终局由服务端落库
        }
      };
      let errorFlag = false;
      // 起手先通告会话 id：新会话的行已在上面建好，客户端立刻采纳——终止/观战从此帧起即有正确目标
      send({ type: "start", docId });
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
          } else if (part.type === "tool-input-delta") {
            // write_doc 的入参以 JSON 增量流式下发，前端据此在邮件区直播写入过程
            if (inputNames.get(part.id) === "write_doc") send({ type: "doc-delta", delta: part.delta });
          } else if (part.type === "tool-call") {
            if (segMs === null && thoughtStartAt !== null) segMs = Date.now() - thoughtStartAt;
            const at = new Date().toISOString();
            toolFlow.push({ call: { toolCallId: part.toolCallId, toolName: part.toolName, input: part.input, at } });
            runFrames.push({ phase: "call", name: part.toolName, detail: JSON.stringify(part.input ?? {}).slice(0, 120), at });
            send({ type: "tool", phase: "call", name: part.toolName, detail: JSON.stringify(part.input ?? {}).slice(0, 120) });
            if (part.toolName === "write_doc") {
              const content = (part.input as { content?: string } | undefined)?.content ?? "";
              lastDoc = content;
              send({ type: "doc", content });
            }
          } else if (part.type === "tool-result") {
            const out = typeof part.output === "string" ? part.output : JSON.stringify(part.output ?? "");
            const f = [...toolFlow].reverse().find((x) => x.call.toolCallId === part.toolCallId && x.output === undefined);
            if (f) f.output = out;
            if (part.toolName === "write_doc") {
              const content = (f?.call.input as { content?: string } | undefined)?.content ?? "";
              lastDoc = content || lastDoc;
              runFrames.push({ phase: "result", name: part.toolName, detail: String(content.replace(/<[^>]+>/g, "").length), at: new Date().toISOString() });
              send({ type: "tool", phase: "result", name: part.toolName, detail: String(content.replace(/<[^>]+>/g, "").length) });
            } else if (part.toolName !== "ask_user") {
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
              send({ type: "error", message: part.error instanceof Error ? part.error.message : String(part.error) });
            }
          } else if (part.type === "abort") {
            // 主动中止（ask_user 暂停或显式停止）：收尾在循环外按 parked/stopped 分流
          }
        }
      } catch (e) {
        // abort 在 ask_user execute 里触发属预期路径；显式停止（runs 端点）也不发 error——服务端会按中止收尾落库
        const stoppedAbort = abortCtrl.signal.aborted && !parkedSnapshot;
        if (!parkedSnapshot && !stoppedAbort) {
          errorFlag = true;
          send({ type: "error", message: e instanceof Error ? e.message : String(e) });
        }
      }

      try {
        if (parkedSnapshot && runKey) {
          // parked：对话轮无产出不落消息；本轮已写过正文则先落一条内容节点（与原客户端 parked 收尾同口径）
          if (lastDoc !== null && lastDoc !== currentContent) {
            await persistRound({ docId, scene: ctx.scene, title, messages: uiMessages, content: lastDoc, facts: factsJson(body, factsExtra ? `${bodyToolFacts}\n${factsExtra}` : bodyToolFacts), advisorId, targetId });
          }
          endRun(docId, "parked", { parked: { questions: parkedSnapshot.pendingAsk.questions } });
          send({ type: "parked", runKey, questions: parkedSnapshot.pendingAsk.questions, docId });
        } else if (errorFlag) {
          removeRun(docId);
        } else {
          const stopped = abortCtrl.signal.aborted;
          const segs = [
            ...carriedSegs,
            ...(thoughtAcc.trim()
              ? [{ text: thoughtAcc, ms: Math.max(1000, segMs ?? (thoughtStartAt !== null ? Date.now() - thoughtStartAt : 0)) }]
              : []),
          ];
          const exec = execFromFrames(runFrames);
          const now = new Date().toISOString();
          const assistantMsg: PersistMsg = {
            role: "assistant",
            at: now,
            content: "",
            ...(textAcc.trim() ? { note: textAcc.trim() } : {}),
            action: "chat",
            ...(exec.length ? { exec } : {}),
            ...(segs.length ? { thoughtSegs: segs } : {}),
          };
          const finalMessages: PersistMsg[] = [
            ...uiMessages,
            assistantMsg,
            ...(stopped ? [{ role: "system" as const, at: now, content: "对话已中止" }] : []),
          ];
          const persistedId = await persistRound({
            docId,
            scene: ctx.scene,
            title,
            messages: finalMessages,
            content: lastDoc ?? currentContent,
            facts: factsJson(body, factsExtra ? `${bodyToolFacts}\n${factsExtra}` : bodyToolFacts),
            advisorId,
            targetId,
          });
          endRun(docId, stopped ? "stopped" : "done");
          send({ type: "done", factsExtra, docId: persistedId, stopped });
          removeRun(docId);
        }
      } catch (e) {
        // 落库失败不吞帧：照常发 done 让界面收尾，错误进日志（此刻正文只存在于本轮对话，刷新即失——需人工排查）
        console.error("[statement/generate] 服务端落库失败", e);
        if (!parkedSnapshot) send({ type: "done", factsExtra, docId, stopped: abortCtrl.signal.aborted });
        removeRun(docId);
      }
      try {
        controller.close();
      } catch {
        // 客户端已断开：流已取消，close 无效属预期
      }
    },
    // 连接断开（页面刷新/关闭/网络断）不终止生成：任务归服务端（ZCode 语义），终局由服务端落库；
    // 停止只走显式端点 POST /api/statement/runs?action=stop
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
