import { randomUUID } from "node:crypto";

import type { ModelMessage, UserModelMessage } from "ai";

import { AI_PROMPTS, buildSystemPrompt, buildToolSection } from "@/lib/ai/prompts";
import { modelForFeature } from "@/lib/ai";
import { agentRunConflict, runAgentStream } from "@/lib/ai/agent/stream";
import { extractText, isImageExt, readStoredFile, toImagePart, EXTRACT_MAX_CHARS } from "@/lib/ai/extract";
import {
  buildAttachmentRoster,
  bumpEntries,
  compactImages,
  docKey,
  dropRefs,
  imageKeyFromPath,
  parseAttachments,
  readChatTmpAsset,
  resolveChatTmp,
  serializeAttachments,
  SESSION_DOC_MAX,
  sweepChatTmp,
  toView,
  touchEntries,
  type AttachmentAdd,
  type SessionAttachment,
} from "@/lib/ai/session-attachments";
import { buildWriterContext, factsJson, persistRound, type PersistMsg } from "@/features/writer/server/persist";
import { resolveTools } from "@/lib/ai/tools";
import { sceneMeta } from "@/lib/writer";
import { prisma } from "@/lib/prisma";
import { tool } from "ai";
import { z } from "zod";

export const maxDuration = 120;

type ChatMsg = { role: "user" | "assistant"; content: string };

/** composer 发来的附件卡：key 是会话附件条目标识（端点算好回传），ext 分派图片/文档，text/empty 是解析结果 */
type AttachmentPayload = { id?: number; name?: string; ext?: string; key?: string; text?: string; empty?: boolean; size?: number };
type ImagePayload = { name?: string; ext?: string; assetPath?: string; key?: string };

/** 对话历史注入上限：最近 10 条（assistant 为完整正文，量可控） */
const HISTORY_MAX = 10;
const HISTORY_MSG_MAX = 6_000;

/** 附件使用规则（静态，进 system 不破前缀缓存）：清单与正文每轮会变，按缓存铁律只放请求末尾 */
const ATTACHMENT_RULES = [
  "",
  "会话附件规则：",
  "- 本会话可用附件以请求末尾的清单为准；涉及附件内容前必须先调用 read_attachment 获取正文，不得凭文件名猜测或杜撰内容。",
  "- 图片不通过工具获取：清单里标「已随消息提供」的图片已经作为图片随历史消息给出，直接看图即可。",
  "- 清单里标「已清除」或「文件已过期」的附件当前不在会话中，需要时请用户重新提供，不要编造其内容。",
].join("\n");

/** 文书生成（流式）：标准 messages 架构——system 位 = AI 中心场景模板 + 对话规则 + 输出格式/排版约束，
 *  历史按原生 user/assistant 轮次传递（存活图片按 turnAnchor 锚定注入原轮），最后一条 user =
 *  当前稿 + 引用 + 附件清单 + 本轮指令。附件正文存会话附件（StatementDoc.attachments），
 *  模型用 read_attachment 工具按需取；图片每轮全量注入（chat-tmp 资产，超阈值批量压缩）。
 *  意图不清 → ask_user 暂停续跑；连接断开不终止生成（任务归宿主）；显式停止走 /api/ai/runs。
 *  生成循环/帧协议/挂起快照都在公共骨架 runAgentStream（lib/ai/agent/stream），这里只组装文书上下文与落库。 */
export async function POST(req: Request) {
  const mf = await modelForFeature("writer-doc");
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
    ctx = await buildWriterContext(body);
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }

  const meta = AI_PROMPTS.find((p) => p.id === `writer-${ctx.scene}`);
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

  const resume = (body.resume ?? null) as { runKey?: string; answer?: string } | null;
  let docId = Number(body.docId ?? 0) || 0;
  /** 落库用的对话前缀：新指令轮 = body.messages + 本轮 user 消息；续跑轮 = body.messages（指令已在其中） */
  let uiMessages: PersistMsg[];
  let startMessages: ModelMessage[] = [];
  /** 本轮用户指令随快照下发（观战端先同步气泡）；续跑轮不传 */
  let pendingUser: { content: string; at: string } | null = null;
  /** 会话附件终值随 start 帧下发（发起窗口同步附件栏与移除提示）；续跑轮只同步不清点 */
  let sessionAttachments: { list: ReturnType<typeof toView>; notices: string[] } | null = null;
  /** read_attachment 的数据源：本会话的文档附件条目（续跑轮同样要挂，模型续写时可能再取） */
  let docEntries: SessionAttachment[] = [];

  if (resume?.runKey) {
    uiMessages = bodyMsgs;
    if (!docId) return Response.json({ ok: false, error: "续跑请求缺少会话 id" }, { status: 400 });
    const docRow = await prisma.statementDoc.findUnique({ where: { id: docId }, select: { attachments: true } });
    docEntries = parseAttachments(docRow?.attachments);
    sessionAttachments = { list: toView(docEntries), notices: [] };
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
    // 指令携带的附件卡与贴图：key 由端点算好随卡回传，服务端按内容再推导一遍（id/资产路径/文本 hash）
    const attachments: AttachmentPayload[] = Array.isArray(body.attachments)
      ? body.attachments.filter((a: unknown) => !!a && typeof (a as { name?: unknown }).name === "string").slice(0, 8)
      : [];
    const images: ImagePayload[] = (Array.isArray(body.images) ? body.images : []).slice(0, 20) as ImagePayload[];
    /** 编辑重发：被剔除轮引用过的 key（客户端从该轮消息的 aKeys 带回） */
    const prevKeys: string[] = Array.isArray(body.prevKeys)
      ? (body.prevKeys as unknown[]).filter((k): k is string => typeof k === "string")
      : [];
    const quote = typeof body.quote === "string" ? body.quote.trim().slice(0, 8_000) : "";

    // —— 会话附件（引用计数接管存留）：upsert 本轮 keys → 摘除差集 → 图片压缩 → 落库 ——
    const docRow = docId ? await prisma.statementDoc.findUnique({ where: { id: docId }, select: { attachments: true } }) : null;
    let entries = parseAttachments(docRow?.attachments);
    const uuid = randomUUID();
    /** 服务端推导 key（与端点同源；payload key 只在推导不能时兜底，如编辑重发回填的本地文档卡） */
    const keyOfAttachment = (a: AttachmentPayload): string | null => {
      if (a.id != null && Number.isInteger(a.id)) return `m${a.id}`;
      const text = typeof a.text === "string" ? a.text : "";
      if (text) return docKey({ name: String(a.name), ext: String(a.ext ?? ""), text });
      if (a.key && /^[mah][0-9a-f]{1,64}$/.test(a.key)) return a.key;
      return docKey({ name: String(a.name).slice(0, 80), ext: String(a.ext ?? ""), text: "" });
    };
    const adds: AttachmentAdd[] = [];
    const currentKeys: string[] = [];
    for (const a of attachments) {
      const key = keyOfAttachment(a);
      if (!key) continue;
      const ext = String(a.ext ?? "").toLowerCase();
      const isImg = isImageExt(ext);
      currentKeys.push(key);
      if (isImg) {
        adds.push({ key, name: String(a.name).slice(0, 80), ext, kind: "image", sourceId: a.id });
      } else {
        adds.push({
          key,
          name: String(a.name).slice(0, 80),
          ext,
          kind: "doc",
          ...(typeof a.text === "string" && a.text ? { text: a.text.slice(0, EXTRACT_MAX_CHARS) } : {}),
          ...(a.id != null ? { sourceId: a.id } : {}),
          ...(typeof a.size === "number" && Number.isFinite(a.size) ? { size: a.size } : {}),
        });
      }
    }
    for (const img of images) {
      const assetPath = typeof img.assetPath === "string" ? img.assetPath : "";
      if (!resolveChatTmp(assetPath)) continue;
      const key = imageKeyFromPath(assetPath);
      currentKeys.push(key);
      adds.push({ key, name: String(img.name ?? "图片").slice(0, 80), ext: String(img.ext ?? "png").toLowerCase(), kind: "image", assetPath });
    }
    const bump = bumpEntries(entries, adds, uuid);
    entries = bump.list;
    const drop = await dropRefs(entries, prevKeys, currentKeys);
    entries = drop.list;
    const compact = await compactImages(entries, currentKeys);
    entries = compact.list;
    const notices = [
      ...drop.removed.map((n) => `已移出本会话附件：「${n}」`),
      ...compact.cleared.map((n) => `图片压缩已清除旧图：「${n}」（需要请重新提供）`),
    ];
    const liveDocs = entries.filter((e) => e.kind === "doc").length;
    if (liveDocs > SESSION_DOC_MAX) notices.push(`会话附件已有 ${liveDocs} 份文档（上限 ${SESSION_DOC_MAX}），请在附件栏摘除不需要的`);
    docEntries = entries.filter((e) => e.kind === "doc");

    // —— prompt 组装 ——
    // 历史轮次：存活图片按 turnAnchor 锚定注入原轮消息（纯追加，两次压缩之间整段前缀缓存命中）；
    // 锚点不在历史窗口（被剔除/超窗）的图退回挂尾部注入
    const historyMsgs: ModelMessage[] = history.map((m) =>
      m.role === "user" ? { role: "user" as const, content: m.content } : { role: "assistant" as const, content: m.content },
    );
    const rawHist = (Array.isArray(body.messages) ? (body.messages as PersistMsg[]) : [])
      .filter((m) => m.role === "user" || m.role === "assistant")
      .slice(-HISTORY_MAX);
    const histUuids = new Set(rawHist.filter((m) => m.role === "user").map((m) => m.uuid).filter((u): u is string => !!u));
    const imagePartsByUuid = new Map<string, { type: "image"; image: string }[]>();
    const tailImageParts: { type: "image"; image: string }[] = [];
    const expiredImageKeys: string[] = [];
    for (const e of entries) {
      if (e.kind !== "image" || e.cleared) continue;
      const part = e.assetPath
        ? await imagePartFromAsset(e.assetPath)
        : e.sourceId != null
          ? await imagePartFromLibrary("material", e.sourceId, e.ext)
          : null;
      if (!part) {
        expiredImageKeys.push(e.key);
        continue;
      }
      if (e.turnAnchor && histUuids.has(e.turnAnchor)) {
        const arr = imagePartsByUuid.get(e.turnAnchor) ?? [];
        arr.push(part);
        imagePartsByUuid.set(e.turnAnchor, arr);
      } else {
        tailImageParts.push(part);
      }
    }
    const historyWithImages: ModelMessage[] = rawHist
      .filter((m) => m.role === "user" || m.role === "assistant")
      .slice(-HISTORY_MAX)
      .map((m, i) => {
        const parts = m.uuid ? imagePartsByUuid.get(m.uuid) : undefined;
        const base = historyMsgs[i];
        // turnAnchor 只记在用户轮（图片锚定注入位），assistant 轮不可能有锚定图
        if (m.role !== "user" || !parts?.length || !base) return base;
        return {
          role: "user" as const,
          content: [{ type: "text" as const, text: typeof base.content === "string" ? base.content : String(base.content) }, ...parts],
        } as UserModelMessage;
      });

    const userParts: string[] = [];
    if (currentContent.trim()) userParts.push(`<当前稿>\n${currentContent}\n</当前稿>`);
    if (quote) userParts.push(`<引用内容>\n用户从工作台划选的摘录，附部分摘录的就近上下文（正文摘录的段落号与当前稿一致）：定位与修改以摘录及其段落号为准，附近内容仅供理解上下文：\n${quote}\n</引用内容>`);
    // 缓存铁律：清单与一切每轮会变的内容放请求末尾，绝不进 system——附件变动才不会打爆前缀缓存
    const roster = buildAttachmentRoster(
      "附件引用",
      "本会话可用附件（正文不随清单给出，需要时用 read_attachment 工具按名称获取；图片已随消息提供，不占用工具）：",
      entries,
      expiredImageKeys,
    );
    if (roster) userParts.push(roster);
    const effectiveInstruction = instruction || (images.length ? "（用户本轮只发送了图片，请结合图片处理本轮请求）" : "请按上方配置生成完整正文。");
    userParts.push(`<用户本轮指令>${effectiveInstruction}</用户本轮指令>`);
    if (restoreNotice) userParts.push(`<回退说明>${restoreNotice}</回退说明>`);

    const userText = userParts.join("\n\n");
    // 图片走 ai SDK 多模态 parts（锚定原轮 + 尾部兜底）；落库的 messages 不含图
    startMessages = [
      ...historyWithImages,
      {
        role: "user" as const,
        content: tailImageParts.length ? [{ type: "text", text: userText }, ...tailImageParts] : userText,
      },
    ];
    uiMessages = [
      ...bodyMsgs,
      { role: "user", at: new Date().toISOString(), content: effectiveInstruction, uuid, ...(currentKeys.length ? { aKeys: buildTurnKeyRefs(entries, currentKeys) } : {}) },
    ];
    sessionAttachments = { list: toView(entries), notices };

    // 并发防护：同会话已有运行中的生成（观战窗口/双开）一律拒绝；parked 不拦（编辑重发的逃生门）
    const conflict = agentRunConflict(`writer:${docId}`);
    if (conflict) return conflict;

    // 生成前先落库本轮指令与附件终值（ask_user 暂停后刷新/退出，指令必须已在库里）：无 id 新建，有 id 只同步对话
    const attachmentsJson = serializeAttachments(touchEntries(entries, currentKeys));
    try {
      if (docId) {
        await prisma.statementDoc.update({
          where: { id: docId },
          data: {
            ...(title ? { title } : {}),
            facts: factsJson(body, bodyToolFacts),
            messages: JSON.stringify(uiMessages.slice(-40)),
            attachments: attachmentsJson,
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
            attachments: attachmentsJson,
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
    // chat-tmp TTL 扫描顺带跑（10 分钟节流，不阻塞）
    void sweepChatTmp();

    // 新指令轮：本轮用户消息随快照下发（观战端先把气泡同步进对话流，再接思考/正文——ZCode 多端同步同款）
    const lastUserMsg = uiMessages[uiMessages.length - 1];
    pendingUser = { content: typeof lastUserMsg?.content === "string" ? lastUserMsg.content : "", at: String(lastUserMsg?.at ?? new Date().toISOString()) };
  }

  // 只读工具按场景分配（续跑轮同样要挂，模型续写时可能再次调用）；ask_user 恒可用（控制流工具，不进数据工具池、不受名单约束）
  const enabledTools = await resolveTools(meta.id);
  // 会话内无文档附件时不挂 read_attachment；批量入参（一次调用返回多份正文，N 份附件 N 步变 1 步）
  if (docEntries.length) {
    enabledTools.read_attachment = buildReadAttachmentTool(docEntries);
  }
  const toolBlock = buildToolSection([...Object.keys(enabledTools), "ask_user", "write_doc"]);
  const system = buildSystemPrompt(meta.template, ctx.vars, ctx.scene, { toolBlock }) + (docEntries.length ? ATTACHMENT_RULES : "");

  return runAgentStream({
    feature: "writer-doc",
    model: mf,
    usageMeta: { scene: ctx.scene },
    system,
    messages: startMessages,
    tools: enabledTools,
    artifact: {
      name: "write_doc",
      description:
        "写入或更新邮件正文（邮件区唯一的正文写入通道）。content 传完整新版正文（受约束 HTML），每次全量覆盖而非差异片段；纯说明性回复不要调用本工具。",
      contentDescription: "完整新版正文，受约束 HTML 片段",
      charCount: (content) => content.replace(/<[^>]+>/g, "").length,
    },
    snapshotKey: `statement-run-doc-${docId}`,
    runId: `writer:${docId}`,
    label: sceneMeta(ctx.scene).label,
    sessionId: docId,
    pendingUser,
    sessionAttachments,
    resume: resume?.runKey ? { runKey: resume.runKey, answer: resume.answer } : null,
    finalize: async ({ stopped, segs, text, exec, factsExtra, artifact }) => {
      const now = new Date().toISOString();
      const assistantMsg: PersistMsg = {
        role: "assistant",
        at: now,
        content: "",
        ...(text.trim() ? { note: text.trim() } : {}),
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
        content: artifact ?? currentContent,
        facts: factsJson(body, factsExtra ? `${bodyToolFacts}\n${factsExtra}` : bodyToolFacts),
        advisorId,
        targetId,
      });
      return { factsExtra, docId: persistedId };
    },
    onParked: async ({ artifact, factsExtra }) => {
      // parked：对话轮无产出不落消息；本轮已写过正文则先落一条内容节点（与客户端 parked 收尾同口径）
      if (artifact !== null && artifact !== currentContent) {
        await persistRound({
          docId,
          scene: ctx.scene,
          title,
          messages: uiMessages,
          content: artifact,
          facts: factsJson(body, factsExtra ? `${bodyToolFacts}\n${factsExtra}` : bodyToolFacts),
          advisorId,
          targetId,
        });
      }
    },
  });
}

/** 轮次引用的附件标识（落库进 messages JSON，编辑重发据此回填卡与算摘除差集；只存标识与资产路径） */
function buildTurnKeyRefs(entries: SessionAttachment[], keys: string[]) {
  const byKey = new Map(entries.map((e) => [e.key, e]));
  const refs: NonNullable<PersistMsg["aKeys"]> = [];
  for (const key of keys) {
    const e = byKey.get(key);
    if (!e) continue;
    refs.push({
      key: e.key,
      name: e.name,
      ext: e.ext,
      ...(e.kind === "image" ? { image: true } : {}),
      ...(e.assetPath ? { assetPath: e.assetPath } : {}),
      ...(e.sourceId != null ? { id: e.sourceId } : {}),
      ...(e.size != null ? { size: e.size } : {}),
    });
  }
  return refs;
}

/** chat-tmp 资产 → 多模态 image part；丢失返回 null（清单标「文件已过期」） */
async function imagePartFromAsset(assetPath: string): Promise<{ type: "image"; image: string } | null> {
  const buf = await readChatTmpAsset(assetPath);
  if (!buf) return null;
  const ext = (assetPath.split(".").pop() ?? "jpg").toLowerCase();
  return toImagePart(buf, ext === "jpeg" ? "jpg" : ext);
}

/** 库内图片（材料库/课件）→ 多模态 image part；丢盘返回 null */
async function imagePartFromLibrary(
  source: "material" | "courseware",
  id: number,
  ext: string,
): Promise<{ type: "image"; image: string } | null> {
  const file = await readStoredFile(source, id);
  if (!file) return null;
  return toImagePart(file.buf, file.ext || ext);
}

/** 动态 read_attachment 工具（execute 闭包持有会话附件条目）：
 *  批量按名取正文（一次调用返回多块 <附件>）；未命中返回现存清单让模型自我纠正；
 *  图片名明确答「不走工具」；无正文的库内件按 id 读盘兜底重提（快照语义：重提结果只回本轮不入库） */
function buildReadAttachmentTool(docEntries: SessionAttachment[]) {
  return tool({
    description:
      "获取本会话附件的正文内容（文档类）。names 传附件名（清单里的名字），一次可传多个（批量返回）。图片不走本工具——清单里标「已随消息提供」的图片已随历史消息给出。",
    inputSchema: z.object({
      names: z.array(z.string().min(1)).min(1).max(8).describe("要获取正文的附件名（1~8 个，可批量）"),
    }),
    execute: async ({ names }) => {
      const blocks: string[] = [];
      const misses: string[] = [];
      for (const raw of names.slice(0, 8)) {
        const name = raw.trim().slice(0, 120);
        if (!name) continue;
        const matches = docEntries.filter((e) => e.name === name && !e.cleared);
        const imageMatches = docEntries.filter((e) => e.name === name && e.kind === "image");
        if (imageMatches.length) {
          blocks.push(`<附件 name="${name}">（图片不走工具：已随消息提供，直接看历史消息里的图）</附件>`);
          continue;
        }
        if (!matches.length) {
          misses.push(name);
          continue;
        }
        for (const e of matches) {
          let text = e.text ?? "";
          if (!text && e.sourceId != null) {
            const file = await readStoredFile("material", e.sourceId).catch(() => null);
            if (file) {
              try {
                text = (await extractText(file.buf, file.ext)).text;
              } catch {
                text = "";
              }
            }
          }
          const label = matches.length > 1 ? `${name}（${e.key}）` : name;
          blocks.push(
            text
              ? `<附件 name="${label}">\n${text.slice(0, EXTRACT_MAX_CHARS)}\n</附件>`
              : `<附件 name="${label}">（本附件没有可用正文：提取不到文字且原件不在库内）</附件>`,
          );
        }
      }
      const missNote = misses.length
        ? `\n\n以下附件未找到：${misses.join("、")}。${docEntries.filter((e) => e.kind === "doc" && !e.cleared).length ? `现存可用附件：${docEntries.filter((e) => e.kind === "doc" && !e.cleared).map((e) => e.name).join("、")}` : "会话里目前没有文档附件（可能已被清除或过期）。"}请核对名称后重试，不要杜撰内容。`
        : "";
      return (blocks.length ? blocks.join("\n\n") : "（没有取到任何附件正文）") + missNote;
    },
  });
}
