import type { ModelMessage } from "ai";
import { NextResponse } from "next/server";
import { tool } from "ai";
import { z } from "zod";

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
import { matchChapters } from "@/features/courses/chapter-sync";
import { parseChapters, replaceChapterBlockAt } from "@/features/courses/md";
import { recordCourseVersion } from "@/features/courses/versions";
import { mdDiffCounts, mdWords } from "@/features/courses/md-diff";
import { prisma } from "@/lib/prisma";

export const maxDuration = 120;

/** 历史注入上限：最近 12 条（升序取尾） */
const HISTORY_MAX = 12;
const HISTORY_MSG_MAX = 6_000;

/** 附件使用规则（静态，进 system 不破前缀缓存）：清单与正文每轮会变，按缓存铁律只放请求末尾 */
const ATTACHMENT_RULES = [
  "",
  "会话附件规则：",
  "- 本会话可用课件以请求末尾的清单为准；涉及课件内容前必须先调用 read_attachment 获取正文，不得凭文件名猜测或杜撰内容。",
  "- 图片不通过工具获取：清单里标「已随消息提供」的图片已经作为图片随历史消息给出，直接看图即可。",
  "- 清单里标「已清除」或「文件已过期」的附件当前不在会话中，需要时请用户重新提供，不要编造其内容。",
].join("\n");

/** 章节辅助对话（agent 运行）：思考流 + ask_user 澄清 + write_chapter 直改章节（artifact 帧）。
 *  消息挂对话线程（LearnChatThread，一章可多条）；AI 改章节 = 同事务更新 LearnCourse.md
 *  （replaceChapterBlockAt 做块级手术）与 LearnChapter.content，并记课程版本；
 *  改动前后文进助手消息 meta.docEdit（对话区产出卡的数据源，也是编辑重发回退的依据）。
 *  课件/图片存会话附件（thread.attachments，跨轮可见）：正文模型用 read_attachment 按需取，
 *  图片按 turnAnchor（首次附上的消息行）锚定注入原轮，超阈值批量压缩。
 *  生成循环/帧协议/挂起快照走公共骨架 runAgentStream（lib/ai/agent/stream），显式停止走 /api/ai/runs。 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as
    | {
        chapterId?: number;
        threadId?: number;
        message?: string;
        quote?: string;
        /** 课件卡：key 是会话附件条目标识，text/empty 是 /api/ai/extract 的解析结果 */
        attachments?: { id?: number; name?: string; ext?: string; key?: string; text?: string; empty?: boolean }[];
        /** 本轮贴图（chat-tmp 资产相对路径）：随请求带给模型（多模态 parts），不落库 */
        images?: { name?: string; ext?: string; assetPath?: string; key?: string }[];
        /** 编辑重发：被剔除轮引用过的附件 key（摘除差集） */
        prevKeys?: string[];
        /** 发送时刻用户是否处于编辑态（true = write_chapter 写入前挂起等确认） */
        editing?: boolean;
        resume?: { runKey?: string; answer?: string };
      }
    | null;
  const chapterId = Number(body?.chapterId);
  if (!Number.isInteger(chapterId)) {
    return NextResponse.json({ ok: false, error: "参数缺失" }, { status: 400 });
  }
  const chapter = await prisma.learnChapter.findUnique({
    where: { id: chapterId },
    include: { course: { select: { id: true, name: true, md: true } } },
  });
  if (!chapter) {
    return NextResponse.json({ ok: false, error: "章节不存在" }, { status: 404 });
  }
  const mf = await modelForFeature("course-chat");
  if (!mf) {
    return NextResponse.json(
      { ok: false, error: "课程问答还没有分配模型，请到 AI 中心「模型指派」设置" },
      { status: 400 },
    );
  }

  const runId = `course:${chapterId}`;
  const snapshotKey = `learn-run-chapter-${chapterId}`;
  const resume = (body?.resume ?? null) as { runKey?: string; answer?: string } | null;
  const threadId = Number(body?.threadId);

  // 续跑轮的挂起快照里存有 chapterId 冗余校验对象外的上下文；这里只按 key 取（骨架重建对话）
  if (resume?.runKey && resume.runKey !== snapshotKey) {
    return NextResponse.json({ ok: false, error: "续跑 key 与章节不符" }, { status: 400 });
  }

  const threadRow =
    Number.isInteger(threadId) && threadId > 0
      ? await prisma.learnChatThread.findFirst({ where: { id: threadId, chapterId } })
      : null;
  if (!threadRow) {
    return NextResponse.json({ ok: false, error: "对话线程不存在" }, { status: 400 });
  }

  /** 会话附件终值随 start 帧下发（发起窗口同步附件栏与移除提示）；续跑轮只同步不清点 */
  let sessionAttachments: { list: ReturnType<typeof toView>; notices: string[] } | null = null;
  /** read_attachment 的数据源：本线程的文档附件条目（续跑轮同样要挂） */
  let docEntries: SessionAttachment[] = [];
  let startMessages: ModelMessage[] = [];
  /** 观战端先同步的用户气泡（本轮指令原文；续跑轮不传） */
  let pendingContent = "";

  if (!resume?.runKey) {
    const instruction = (body?.message ?? "").trim().slice(0, 4_000);
    const quote = (body?.quote ?? "").trim().slice(0, 16_000);
    // 课件卡与贴图：key 由端点算好随卡回传，服务端按内容再推导一遍
    const attachmentsRaw = (Array.isArray(body?.attachments) ? body.attachments : [])
      .filter((a): a is { id?: number; name?: string; ext?: string; key?: string; text?: string; empty?: boolean; size?: number } => !!a && typeof a.name === "string")
      .slice(0, 8);
    const imagesRaw = (Array.isArray(body?.images) ? body.images : []).slice(0, 20) as {
      name?: string; ext?: string; assetPath?: string; key?: string;
    }[];
    const prevKeys = (Array.isArray(body?.prevKeys) ? body.prevKeys : []).filter((k): k is string => typeof k === "string");
    // 纯图轮次：没文字但有卡也能发
    const hasCards = attachmentsRaw.length > 0 || imagesRaw.length > 0;
    if (!instruction && !hasCards) {
      return NextResponse.json({ ok: false, error: "参数缺失" }, { status: 400 });
    }

    // —— 会话附件（引用计数）：key 推导与 upsert 增量（消息行还没建，turnAnchor 在创建后补） ——
    const entries = parseAttachments(threadRow.attachments);
    const chipIds = attachmentsRaw.map((a) => Number(a.id)).filter((id) => Number.isInteger(id) && id > 0);
    // 课件卡只认本课程真实存在的课件行（名称以库里为准，防伪造）
    const coursewareRows = chipIds.length
      ? await prisma.learnFile.findMany({
          where: { id: { in: chipIds }, courseId: chapter.courseId, kind: "courseware" },
          select: { id: true, name: true, ext: true, storedPath: true, size: true },
          orderBy: { id: "asc" },
        })
      : [];
    const rowById = new Map(coursewareRows.map((r) => [r.id, r]));
    const adds: AttachmentAdd[] = [];
    const currentKeys: string[] = [];
    for (const a of attachmentsRaw) {
      // 库内课件行校验通过才收（防伪造 id）；名称以库里为准
      const row = a.id != null ? rowById.get(a.id) : null;
      if (a.id != null && !row) continue;
      const ext = (row?.ext ?? a.ext ?? "").toLowerCase();
      const isImg = isImageExt(ext);
      const key = row ? `m${row.id}` : a.key && /^[mah][0-9a-f]{1,64}$/.test(a.key) ? a.key : docKey({ name: String(a.name ?? "附件"), ext, text: a.text ?? "" });
      currentKeys.push(key);
      if (isImg) {
        adds.push({ key, name: String(row?.name ?? a.name ?? "附件").slice(0, 80), ext, kind: "image", sourceId: row?.id ?? a.id });
      } else {
        adds.push({
          key,
          name: String(row?.name ?? a.name ?? "附件").slice(0, 80),
          ext,
          kind: "doc",
          ...(a.text ? { text: a.text.slice(0, EXTRACT_MAX_CHARS) } : {}),
          ...(row ? { sourceId: row.id } : {}),
          ...(row?.size ? { size: row.size } : typeof a.size === "number" && Number.isFinite(a.size) ? { size: a.size } : {}),
        });
      }
    }
    for (const img of imagesRaw) {
      const assetPath = typeof img.assetPath === "string" ? img.assetPath : "";
      if (!resolveChatTmp(assetPath)) continue;
      const key = imageKeyFromPath(assetPath);
      currentKeys.push(key);
      adds.push({ key, name: String(img.name ?? "图片").slice(0, 80), ext: String(img.ext ?? "png").toLowerCase(), kind: "image", assetPath });
    }

    /** 轮次引用的附件标识（进消息 meta，编辑重发据此回填卡与算摘除差集） */
    const turnKeyRefs = adds.map((a) => ({
      key: a.key,
      name: a.name,
      ext: a.ext,
      ...(a.kind === "image" ? { image: true } : {}),
      ...(a.assetPath ? { assetPath: a.assetPath } : {}),
      ...(a.sourceId != null ? { id: a.sourceId } : {}),
      ...(a.size != null ? { size: a.size } : {}),
    }));

    // 并发防护：同章已有运行中的生成一律拒绝
    const conflict = agentRunConflict(runId);
    if (conflict) return conflict;

    // 指令先落库（连接断开/挂起后刷新，指令必须已在库里；aKeys 进 meta 供编辑重发）；
    // 「新对话」首条发言自动取为线程标题（update 顺带刷新 updatedAt 供历史列表排序）
    const effectiveInstruction = instruction || "（用户本轮只发送了图片，请根据图片回应）";
    pendingContent = effectiveInstruction;
    const userRow = await prisma.learnChatMessage.create({
      data: {
        courseId: chapter.courseId,
        chapterId,
        threadId: threadRow.id,
        role: "user",
        content: effectiveInstruction,
        ...(turnKeyRefs.length ? { meta: { aKeys: turnKeyRefs } } : {}),
      },
    });
    await prisma.learnChatThread.update({
      where: { id: threadRow.id },
      data: { title: threadRow.title === "新对话" && effectiveInstruction ? effectiveInstruction.slice(0, 24) : undefined },
    });

    // 引用计数收尾：upsert（turnAnchor = c<消息行 id>，图片锚定注入位）→ 摘除差集 → 图片压缩 → 落库
    const bump = bumpEntries(entries, adds, `c${userRow.id}`);
    let next = bump.list;
    const drop = await dropRefs(next, prevKeys, currentKeys);
    next = drop.list;
    const compact = await compactImages(next, currentKeys);
    next = compact.list;
    const notices = [
      ...drop.removed.map((n) => `已移出本会话附件：「${n}」`),
      ...compact.cleared.map((n) => `图片压缩已清除旧图：「${n}」（需要请重新提供）`),
    ];
    const liveDocs = next.filter((e) => e.kind === "doc").length;
    if (liveDocs > SESSION_DOC_MAX) notices.push(`会话附件已有 ${liveDocs} 份文档（上限 ${SESSION_DOC_MAX}），请在附件栏摘除不需要的`);
    docEntries = next.filter((e) => e.kind === "doc");
    await prisma.learnChatThread.update({
      where: { id: threadRow.id },
      data: { attachments: serializeAttachments(touchEntries(next, currentKeys)) },
    });
    sessionAttachments = { list: toView(next), notices };
    void sweepChatTmp();

    // 历史：刚落的指令轮之后取若干条（DB 是事实源；文本消息纯文本，图片按锚点另注入）
    const history = await prisma.learnChatMessage.findMany({
      where: { threadId: threadRow.id, role: { in: ["user", "assistant"] } },
      orderBy: { id: "desc" },
      take: HISTORY_MAX + 1,
    });
    const prior = history.slice(1).filter((m) => m.content.trim()).reverse().slice(-HISTORY_MAX);
    // 存活图片按 turnAnchor（c<消息行 id>）锚定注入原轮；锚点不在历史窗口的退回挂尾部注入
    const imagePartsByRow = new Map<number, { type: "image"; image: string }[]>();
    const tailImageParts: { type: "image"; image: string }[] = [];
    const expiredImageKeys: string[] = [];
    for (const e of next) {
      if (e.kind !== "image" || e.cleared) continue;
      const part = e.assetPath
        ? await imagePartFromAsset(e.assetPath)
        : e.sourceId != null
          ? await imagePartFromLibrary("courseware", e.sourceId, e.ext)
          : null;
      if (!part) {
        expiredImageKeys.push(e.key);
        continue;
      }
      const anchorRow = e.turnAnchor?.startsWith("c") ? Number(e.turnAnchor.slice(1)) : NaN;
      if (Number.isInteger(anchorRow) && prior.some((m) => m.id === anchorRow)) {
        const arr = imagePartsByRow.get(anchorRow) ?? [];
        arr.push(part);
        imagePartsByRow.set(anchorRow, arr);
      } else {
        tailImageParts.push(part);
      }
    }

    startMessages = prior.map((m) => {
      const parts = imagePartsByRow.get(m.id);
      const text = m.content.slice(0, HISTORY_MSG_MAX);
      // turnAnchor（c<行 id>）只记在用户轮，assistant 轮不可能有锚定图
      if (m.role === "assistant") return { role: "assistant" as const, content: text };
      return parts?.length
        ? { role: "user" as const, content: [{ type: "text" as const, text }, ...parts] }
        : { role: "user" as const, content: text };
    });

    const userParts: string[] = [];
    if (chapter.content.trim()) userParts.push(`<本章资料>\n${chapter.content}\n</本章资料>`);
    if (quote) userParts.push(`<引用内容>\n用户从工作台划选的摘录（就近附 90 字上下文）：定位与修改以摘录为准，附近内容仅供理解上下文：\n${quote}\n</引用内容>`);
    // 缓存铁律：清单与一切每轮会变的内容放请求末尾，绝不进 system
    const roster = buildAttachmentRoster(
      "引用课件",
      "本会话可用附件（正文不随清单给出，需要时用 read_attachment 工具按名称获取；图片已随消息提供，不占用工具）：",
      next,
      expiredImageKeys,
    );
    if (roster) userParts.push(roster);
    userParts.push(`<用户本轮指令>${effectiveInstruction}</用户本轮指令>`);
    const userText = userParts.join("\n\n");
    // 图片走 ai SDK 多模态 parts（锚定原轮 + 尾部兜底）；落库的消息不含图
    startMessages.push({
      role: "user",
      content: tailImageParts.length ? [{ type: "text", text: userText }, ...tailImageParts] : userText,
    });
  } else {
    const conflict = agentRunConflict(runId);
    if (conflict) return conflict;
    docEntries = parseAttachments(threadRow.attachments).filter((e) => e.kind === "doc");
    sessionAttachments = { list: toView(parseAttachments(threadRow.attachments)), notices: [] };
  }

  const system = [
    `你是《${chapter.course.name}》这门课的课程助教，正在辅助学习者复习章节「${chapter.title}」。`,
    "回答以本章资料为主要依据；资料没覆盖但回答必需的常识可以补充，开头注明「资料外」。公式一律用 LaTeX（行内 $...$，独立公式 $$...$$）。",
    "回答简短直接、分点给结论，不写客套话，不复述资料原文。",
    "输出分工：说明、讲解、提问一律用对话文本；需要修改章节正文时调用 write_chapter 工具（content 传该章完整新版 Markdown 正文，不含 ## 标题行，每次全量覆盖），不要在对话里贴出正文全文。",
    "意图不清、无法动笔或继续时调用 ask_user 澄清（一次 1~3 题），不要猜测。",
  ].join("\n") + (docEntries.length ? ATTACHMENT_RULES : "");

  return runAgentStream({
    feature: "course-chat",
    model: mf,
    usageMeta: { chapterId, threadId: threadRow.id },
    system,
    messages: startMessages,
    tools: docEntries.length ? { read_attachment: buildReadAttachmentTool(docEntries) } : undefined,
    sessionAttachments,
    artifact: {
      name: "write_chapter",
      description:
        "修改章节正文（正文的唯一写入通道）。content 传该章完整新版 Markdown 正文（不含 ## 标题行），每次全量覆盖而非差异片段；纯说明性回复不要调用本工具。",
      contentDescription: "该章完整新版 Markdown 正文，不含 ## 标题行",
    },
    gateOnArtifact: body?.editing === true || undefined,
    snapshotKey,
    runId,
    label: chapter.title,
    sessionId: chapterId,
    pendingUser: resume?.runKey ? null : { content: pendingContent, at: new Date().toISOString(), threadId: threadRow.id },
    resume: resume?.runKey ? { runKey: resume.runKey, answer: resume.answer } : null,
    finalize: async ({ stopped, segs, text, exec, artifact }) => {
      // 助手消息（正文 = 对话区说明；exec/thoughtSegs/docEdit 进 meta）+ 章节落库（版本入链）
      const changed = artifact !== null && artifact.trim() !== "" && artifact !== chapter.content;
      // 改动轮先算好整篇 MD 的新版与统计（与版本行同函数同口径），随 meta 落库供产出卡展示
      let newMd: string | null = null;
      let mdStats: { additions: number; deletions: number; words: number } | null = null;
      if (changed) {
        const courseMd = (await prisma.learnCourse.findUnique({ where: { id: chapter.courseId }, select: { md: true } }))!.md;
        const rows = await prisma.learnChapter.findMany({
          where: { courseId: chapter.courseId },
          orderBy: { order: "asc" },
          select: { id: true, title: true },
        });
        const diff = matchChapters(rows, parseChapters(courseMd).map((c) => c.title));
        const blockIdx = diff.oldIdByNewIndex.findIndex((id) => id === chapterId);
        newMd = replaceChapterBlockAt(courseMd, blockIdx, artifact);
        mdStats = { ...mdDiffCounts(courseMd, newMd), words: mdWords(newMd) };
      }
      const assistant = await prisma.learnChatMessage.create({
        data: {
          courseId: chapter.courseId,
          chapterId,
          threadId: threadRow.id,
          role: "assistant",
          content: text.trim(),
          meta: {
            ...(exec.length ? { exec } : {}),
            ...(segs.length ? { thoughtSegs: segs } : {}),
            ...(changed && artifact !== null ? { docEdit: { prev: chapter.content, next: artifact, ...mdStats } } : {}),
          },
        },
      });
      if (changed && newMd !== null) {
        // MD 是唯一事实源：块级手术替换该章正文，同事务更新章节行并记 AI 版本
        await prisma.$transaction(async (tx) => {
          await tx.learnCourse.update({ where: { id: chapter.courseId }, data: { md: newMd } });
          await tx.learnChapter.update({ where: { id: chapterId }, data: { content: artifact } });
          await recordCourseVersion(tx, {
            courseId: chapter.courseId,
            prevMd: chapter.course.md,
            nextMd: newMd,
            action: "generate",
            messageId: assistant.id,
            chapterHint: chapter.title,
          }).then(async (v) => {
            // 版本行建好后回填 versionId 到消息 meta（产出卡详情按它异步拉取）
            if (v.id) {
              await tx.learnChatMessage.update({
                where: { id: assistant.id },
                data: {
                  meta: {
                    ...(exec.length ? { exec } : {}),
                    ...(segs.length ? { thoughtSegs: segs } : {}),
                    docEdit: { prev: chapter.content, next: artifact, ...mdStats, versionId: v.id },
                  },
                },
              });
            }
          });
        });
      }
      if (stopped) {
        await prisma.learnChatMessage.create({
          data: { courseId: chapter.courseId, chapterId, threadId: threadRow.id, role: "system", content: "对话已中止" },
        });
      }
      return {};
    },
  });
}

/** chat-tmp 资产 → 多模态 image part；丢失返回 null（清单标「文件已过期」） */
async function imagePartFromAsset(assetPath: string): Promise<{ type: "image"; image: string } | null> {
  const buf = await readChatTmpAsset(assetPath);
  if (!buf) return null;
  const ext = (assetPath.split(".").pop() ?? "jpg").toLowerCase();
  return toImagePart(buf, ext === "jpeg" ? "jpg" : ext);
}

/** 库内图片（课件）→ 多模态 image part；丢盘返回 null */
async function imagePartFromLibrary(
  source: "material" | "courseware",
  id: number,
  ext: string,
): Promise<{ type: "image"; image: string } | null> {
  const file = await readStoredFile(source, id);
  if (!file) return null;
  return toImagePart(file.buf, file.ext || ext);
}

/** 动态 read_attachment 工具（execute 闭包持有本线程的课件条目）：批量按名取正文；
 *  未命中返回现存清单；图片名明确答「不走工具」；无正文的库内件按 id 读盘兜底重提 */
function buildReadAttachmentTool(docEntries: SessionAttachment[]) {
  return tool({
    description:
      "获取本会话课件/附件的正文内容（文档类）。names 传附件名（清单里的名字），一次可传多个（批量返回）。图片不走本工具——清单里标「已随消息提供」的图片已随历史消息给出。",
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
        if (matches.some((e) => e.kind === "image")) {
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
            const file = await readStoredFile("courseware", e.sourceId).catch(() => null);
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
      const liveDocs = docEntries.filter((e) => e.kind === "doc" && !e.cleared);
      const missNote = misses.length
        ? `\n\n以下附件未找到：${misses.join("、")}。${liveDocs.length ? `现存可用附件：${liveDocs.map((e) => e.name).join("、")}` : "会话里目前没有文档附件（可能已被清除或过期）。"}请核对名称后重试，不要杜撰内容。`
        : "";
      return (blocks.length ? blocks.join("\n\n") : "（没有取到任何附件正文）") + missNote;
    },
  });
}

/** 章节消息读取（流式收尾后前端刷新用）：含 meta 展开成 agent ChatMsg 形状；
 *  用户消息的会话图片标识（meta.aKeys）交叉引用附件条目展开成 asset URL（清空的省略），
 *  并随线程返回会话附件栏数据。?threadId= 精确到线程；只给 ?chapterId= 时回落到该章最近活跃的线程。 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const chapterId = Number(url.searchParams.get("chapterId") ?? 0) || 0;
  const threadId = Number(url.searchParams.get("threadId") ?? 0) || 0;
  if (!Number.isInteger(chapterId) || !chapterId) {
    return NextResponse.json({ ok: false, error: "参数缺失" }, { status: 400 });
  }
  let where: { threadId: number } | { chapterId: number };
  let activeThreadId: number | null = threadId || null;
  if (threadId) {
    where = { threadId };
  } else {
    const latest = await prisma.learnChatThread.findFirst({
      where: { chapterId },
      orderBy: { updatedAt: "desc" },
      select: { id: true },
    });
    activeThreadId = latest?.id ?? null;
    where = latest ? { threadId: latest.id } : { chapterId };
  }
  const rows = await prisma.learnChatMessage.findMany({
    where,
    orderBy: { id: "asc" },
  });
  // 章节终值（DB 是唯一事实源）：停止轮只写入了部分流内容时，客户端按它回显，不采用注册表里的残篇
  const chapterRow = await prisma.learnChapter.findUnique({
    where: { id: chapterId },
    select: { content: true },
  });
  const threadRow = activeThreadId
    ? await prisma.learnChatThread.findUnique({ where: { id: activeThreadId }, select: { attachments: true } })
    : null;
  const entries = parseAttachments(threadRow?.attachments);
  const entryByKey = new Map(entries.map((e) => [e.key, e]));
  const messages = rows.map((m) => {
    const meta = (m.meta ?? null) as { exec?: unknown; thoughtSegs?: unknown; docEdit?: unknown; aKeys?: { key: string; name?: string; ext?: string; image?: boolean; assetPath?: string; id?: number; size?: number }[] } | null;
    // 历史气泡显图：本轮引用的图片条目仍存活才展开（清空的省略）
    const imgs = (meta?.aKeys ?? [])
      .filter((k) => k.image && !entryByKey.get(k.key)?.cleared)
      .map((k) => (k.assetPath ? `/api/ai/asset?path=${encodeURIComponent(k.assetPath)}` : k.id != null ? `/api/learn/files/${k.id}` : null))
      .filter((u): u is string => !!u);
    return {
      id: m.id,
      role: m.role,
      content: m.content,
      at: m.createdAt.toISOString(),
      ...(meta?.exec ? { exec: meta.exec } : {}),
      ...(meta?.thoughtSegs ? { thoughtSegs: meta.thoughtSegs } : {}),
      ...(meta?.docEdit ? { docEdit: meta.docEdit } : {}),
      ...(meta?.aKeys ? { aKeys: meta.aKeys } : {}),
      ...(imgs.length ? { images: imgs } : {}),
    };
  });
  return NextResponse.json(
    {
      ok: true,
      messages,
      chapterContent: chapterRow?.content ?? null,
      attachments: toView(entries),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

/** 编辑重发回退：删除 fromId 起的该轮消息（传 threadId 则只在该线程内删）；
 *  轮内 AI 改过章节则先写回旧章节内容（meta.docEdit.prev），回退同样记一版（restore）。
 *  附件存留不在这里动：客户端重发时带 prevKeys（被剔除轮的 aKeys），服务端按差集 refs--。 */
export async function DELETE(request: Request) {
  const url = new URL(request.url);
  const chapterId = Number(url.searchParams.get("chapterId") ?? 0) || 0;
  const fromId = Number(url.searchParams.get("fromId") ?? 0) || 0;
  const threadId = Number(url.searchParams.get("threadId") ?? 0) || 0;
  if (!Number.isInteger(chapterId) || !chapterId || !fromId) {
    return NextResponse.json({ ok: false, error: "参数缺失" }, { status: 400 });
  }
  const chapter = await prisma.learnChapter.findUnique({
    where: { id: chapterId },
    include: { course: { select: { id: true, md: true } } },
  });
  if (!chapter) return NextResponse.json({ ok: false, error: "章节不存在" }, { status: 404 });

  const removed = await prisma.learnChatMessage.findMany({
    where: { chapterId, ...(threadId ? { threadId } : {}), id: { gte: fromId } },
    orderBy: { id: "asc" },
  });
  // 该轮 AI 改过章节：取最后一份旧章节快照做回退（MD 手术 + 章节行），与 write_chapter 落库同一套规则
  let rollback: { prev: string } | null = null;
  for (const m of removed) {
    const meta = (m.meta ?? null) as { docEdit?: { prev?: unknown } } | null;
    if (typeof meta?.docEdit?.prev === "string") rollback = { prev: meta.docEdit.prev };
  }
  let chapterContent: string | null = null;
  await prisma.$transaction(async (tx) => {
    if (rollback) {
      const rows = await tx.learnChapter.findMany({
        where: { courseId: chapter.courseId },
        orderBy: { order: "asc" },
        select: { id: true, title: true },
      });
      const diff = matchChapters(rows, parseChapters(chapter.course.md).map((c) => c.title));
      const blockIdx = diff.oldIdByNewIndex.findIndex((id) => id === chapterId);
      const newMd = replaceChapterBlockAt(chapter.course.md, blockIdx, rollback.prev);
      await tx.learnCourse.update({ where: { id: chapter.courseId }, data: { md: newMd } });
      await tx.learnChapter.update({ where: { id: chapterId }, data: { content: rollback.prev } });
      await recordCourseVersion(tx, {
        courseId: chapter.courseId,
        prevMd: chapter.course.md,
        nextMd: newMd,
        action: "restore",
        chapterHint: chapter.title,
      });
      chapterContent = rollback.prev;
    }
    await tx.learnChatMessage.deleteMany({
      where: { chapterId, ...(threadId ? { threadId } : {}), id: { gte: fromId } },
    });
  });
  return NextResponse.json({ ok: true, rolledBack: !!rollback, chapterContent });
}
