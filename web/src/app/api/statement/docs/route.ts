import { prisma } from "@/lib/prisma";
import { getRun } from "@/lib/ai/agent/runs";
import { writerWords } from "@/features/writer/doc-diff";
import { purgeSessionAssets, sweepChatTmp } from "@/lib/ai/session-attachments";

/** 自动存档扫描：开关开启（AiSetting archive:autoEnabled）时，把最后更新时间早于保留期
 *  （archive:autoDays，默认 14 天）的未存档会话在列表读取时顺带归档；置顶不受影响 */
async function autoArchiveSweep() {
  const rows = await prisma.aiSetting.findMany({
    where: { key: { in: ["archive:autoEnabled", "archive:autoDays"] } },
  });
  if (rows.find((r) => r.key === "archive:autoEnabled")?.value !== "1") return;
  const days = Number(rows.find((r) => r.key === "archive:autoDays")?.value) || 14;
  await prisma.statementDoc.updateMany({
    where: { archivedAt: null, pinned: false, updatedAt: { lt: new Date(Date.now() - days * 86400000) } },
    data: { archivedAt: new Date() },
  });
}

/** 会话记录清单：GET → 按 updatedAt 倒序（含已存档，前端分组展示）；读取前先跑自动存档扫描 */
export async function GET() {
  await autoArchiveSweep();
  // chat-tmp TTL 扫描顺带跑（自动存档扫描同款挂点模式，10 分钟节流，不阻塞响应）
  void sweepChatTmp();
  const docs = await prisma.statementDoc.findMany({
    orderBy: { updatedAt: "desc" },
    select: {
      id: true,
      scene: true,
      title: true,
      advisorId: true,
      targetId: true,
      content: true,
      headId: true,
      facts: true,
      messages: true,
      attachments: true,
      lastAction: true,
      archivedAt: true,
      pinned: true,
      createdAt: true,
      updatedAt: true,
    },
  });
  return Response.json({ ok: true, docs }, { headers: { "Cache-Control": "no-store" } });
}

const ACTIONS = new Set(["generate", "chat", "polish", "expand", "rewrite"]);

/**
 * POST 动作：
 * - action=archive / unarchive：存档与恢复，不动内容
 * - action=rename：仅改标题（会话列表行内重命名）
 * - action=pin / unpin：置顶与取消
 * - action=restore：正文恢复到目标 commit（对话不动），本身也记一条 commit
 * - 其余：保存会话。无 id 新建；有 id 且正文有变时自动记一条版本 commit
 */
export async function POST(req: Request) {
  const fd = await req.json().catch(() => null);
  if (!fd) return Response.json({ ok: false, error: "请求体解析失败" }, { status: 400 });
  const id = Number(fd.id ?? 0) || 0;

  if (fd.action === "archive" || fd.action === "unarchive") {
    if (!id) return Response.json({ ok: false, error: "bad id" }, { status: 400 });
    const doc = await prisma.statementDoc.update({
      where: { id },
      data: { archivedAt: fd.action === "archive" ? new Date() : null },
    });
    return Response.json({ ok: true, doc });
  }

  if (fd.action === "rename") {
    if (!id) return Response.json({ ok: false, error: "bad id" }, { status: 400 });
    const title = String(fd.title ?? "").slice(0, 120);
    const doc = await prisma.statementDoc.update({ where: { id }, data: { title } });
    return Response.json({ ok: true, doc });
  }

  if (fd.action === "pin" || fd.action === "unpin") {
    if (!id) return Response.json({ ok: false, error: "bad id" }, { status: 400 });
    const doc = await prisma.statementDoc.update({
      where: { id },
      data: { pinned: fd.action === "pin" },
    });
    return Response.json({ ok: true, doc });
  }

  // 正文恢复：HEAD 指回目标 + 追加 restore commit（弃用尾巴留在图谱上，非破坏）。
  // patch/加减数由客户端按规范块序列算好上送（与服务端无关的统一口径）；
  // 内容一致（原文相同，或客户端 diff 为空）→ 只把 HEAD 指到目标，不记节点
  if (fd.action === "restore") {
    if (!id) return Response.json({ ok: false, error: "bad id" }, { status: 400 });
    const doc = await prisma.statementDoc.findUnique({ where: { id } });
    if (!doc) return Response.json({ ok: false, error: "原稿不存在" }, { status: 404 });
    const target = await prisma.statementCommit.findFirst({
      where: { id: Number(fd.targetCommitId ?? 0) || 0, docId: id },
    });
    if (!target) return Response.json({ ok: false, error: "目标版本不存在" }, { status: 404 });
    const patch = Array.isArray(fd.patch) ? (fd.patch as { type: string; html: string }[]) : null;
    const additions = Number(fd.additions ?? 0) || 0;
    const deletions = Number(fd.deletions ?? 0) || 0;
    if (doc.headId === target.id || doc.content === target.content || (patch !== null && patch.length === 0)) {
      const moved = await prisma.statementDoc.update({
        where: { id },
        data: { headId: target.id, lastRestoredAt: new Date() },
      });
      return Response.json({ ok: true, doc: moved, unchanged: true });
    }
    const commit = await prisma.statementCommit.create({
      data: {
        docId: id,
        // parent 指向目标节点（而非旧 HEAD）：旧 HEAD 之后的链脱离主线，在图谱上成弃用岔道。
        // patch 仍按「恢复前正文 → 目标正文」计算，恢复节点的红绿卡展示的才是这次恢复动了什么
        parentId: target.id,
        action: "restore",
        content: target.content,
        patch: JSON.stringify(patch ?? []),
        additions,
        deletions,
        words: writerWords(target.content),
        messageIndex: Number(fd.messageIndex ?? 0) || null,
      },
    });
    const row = await prisma.statementDoc.update({
      where: { id },
      data: {
        content: target.content,
        headId: commit.id,
        lastRestoredAt: new Date(),
        ...(Array.isArray(fd.messages) ? { messages: JSON.stringify(fd.messages.slice(-40)) } : {}),
      },
    });
    return Response.json({ ok: true, doc: row, commit });
  }

  /** 编辑重发（ZCode 式）：剔除最后一轮 = HEAD 静默回退到目标节点（不记节点、不插事件行），
   *  正文与对话同时收紧；随后客户端以编辑后的指令走正常生成，新的版本从回退点分叉 */
  if (fd.action === "rerun") {
    if (!id) return Response.json({ ok: false, error: "bad id" }, { status: 400 });
    const doc = await prisma.statementDoc.findUnique({ where: { id } });
    if (!doc) return Response.json({ ok: false, error: "原稿不存在" }, { status: 404 });
    const headId = fd.headId === null ? null : Number(fd.headId ?? 0) || doc.headId;
    // 被剔除轮次的节点一并删除：其对话事件行已随 messages 收紧移除，节点留库只会带着
    // 旧 messageIndex 撞进新对话的标签解析（同一指令显示两遍的根源）
    const keptCount = Array.isArray(fd.messages) ? (fd.messages as unknown[]).length : null;
    const [row] = await prisma.$transaction([
      prisma.statementDoc.update({
        where: { id },
        data: {
          content: String(fd.content ?? ""),
          headId,
          ...(Array.isArray(fd.messages) ? { messages: JSON.stringify(fd.messages.slice(-40)) } : {}),
        },
      }),
      ...(keptCount !== null
        ? [prisma.statementCommit.deleteMany({ where: { docId: id, messageIndex: { gte: keptCount } } })]
        : []),
    ]);
    return Response.json({ ok: true, doc: row });
  }

  const scene = String(fd.scene ?? "taocixin");
  const title = String(fd.title ?? "").slice(0, 120);
  const content = String(fd.content ?? "");
  const facts = JSON.stringify(fd.facts ?? {});
  const messagesArr = Array.isArray(fd.messages) ? fd.messages.slice(-40) : [];
  const messages = JSON.stringify(messagesArr);
  const advisorId = Number(fd.advisorId ?? 0) || null;
  const targetId = Number(fd.targetId ?? 0) || null;

  if (id) {
    const old = await prisma.statementDoc.findUnique({ where: { id } });
    if (!old) return Response.json({ ok: false, error: "原稿不存在" }, { status: 404 });
    // 是否记 commit 由客户端按规范块序列判定（与脏检查/图谱加减同源），patch 也是客户端算好上送的；
    // 原文与现值相同（纯保存元数据）时不记。连续手动编辑并入 HEAD 的编辑节点：一次编辑会话只有一个节点
    let headId = old.headId;
    if (fd.recordCommit !== false && old.content !== content) {
      const patch = Array.isArray(fd.patch) ? (fd.patch as { type: string; html: string }[]) : null;
      const head = old.headId ? await prisma.statementCommit.findUnique({ where: { id: old.headId } }) : null;
      // 连续手动编辑并入 HEAD 的编辑节点：一次编辑会话在图谱上只有一个节点，
      // diff 与时间都取最后一次（生成轮有自己的 lastAction，不算连续编辑，照常新建节点）
      if (head && head.action === "save" && !ACTIONS.has(fd.lastAction)) {
        await prisma.statementCommit.update({
          where: { id: head.id },
          data: {
            content,
            patch: JSON.stringify(patch ?? []),
            additions: Number(fd.additions ?? 0) || 0,
            deletions: Number(fd.deletions ?? 0) || 0,
            words: writerWords(content),
            messageIndex: Number(fd.messageIndex ?? 0) || null,
            at: new Date(),
          },
        });
      } else {
        const commit = await prisma.statementCommit.create({
          data: {
            docId: id,
            parentId: old.headId,
            action: ACTIONS.has(fd.lastAction) ? fd.lastAction : "save",
            content,
            patch: JSON.stringify(patch ?? []),
            additions: Number(fd.additions ?? 0) || 0,
            deletions: Number(fd.deletions ?? 0) || 0,
            words: writerWords(content),
            messageIndex: Number(fd.messageIndex ?? 0) || null,
          },
        });
        headId = commit.id;
      }
    }
    const row = await prisma.statementDoc.update({
      where: { id },
      data: {
        scene,
        title,
        content,
        headId,
        facts,
        messages,
        advisorId,
        targetId,
        // 未传 lastAction（手动存版本）时保持原值
        ...(fd.lastAction === undefined ? {} : { lastAction: ACTIONS.has(fd.lastAction) ? fd.lastAction : "" }),
        // 再次生成视为回到活动状态
        archivedAt: null,
      },
    });
    return Response.json({ ok: true, doc: row });
  }

  const row = await prisma.statementDoc.create({
    data: {
      scene,
      title,
      content,
      facts,
      messages,
      advisorId,
      targetId,
      lastAction: ACTIONS.has(fd.lastAction) ? fd.lastAction : "",
    },
  });
  // 首个非空正文 = 初始快照（无父版，无 diff）；关联生成这版的首条回复，图谱上初始节点据此显示生成指令
  // messageIndex 与其他产出节点同约定：= 首条回复的下标（消费端统一读 messages[messageIndex - 1] 取用户指令）
  if (content.trim()) {
    const assistantIdx = messagesArr.findIndex((m: { role?: string }) => m?.role === "assistant");
    const commit = await prisma.statementCommit.create({
      data: {
        docId: row.id,
        action: "init",
        content,
        words: writerWords(content),
        messageIndex: assistantIdx >= 0 ? assistantIdx : null,
      },
    });
    await prisma.statementDoc.update({ where: { id: row.id }, data: { headId: commit.id } });
  }
  const doc = await prisma.statementDoc.findUnique({ where: { id: row.id } });
  return Response.json({ ok: true, doc });
}

/** 删除会话记录 */
export async function DELETE(req: Request) {
  const id = Number(new URL(req.url).searchParams.get("id") ?? 0);
  if (!id) return Response.json({ ok: false, error: "bad id" }, { status: 400 });
  if (getRun(`writer:${id}`)?.phase === "running") {
    return Response.json({ ok: false, error: "会话正在生成中，请先停止后再删除" }, { status: 409 });
  }
  let doc: { attachments: string };
  try {
    doc = await prisma.statementDoc.delete({ where: { id }, select: { attachments: true } });
  } catch (error) {
    if ((error as { code?: string }).code === "P2025") {
      return Response.json({ ok: false, error: "原稿不存在" }, { status: 404 });
    }
    throw error;
  }
  await purgeSessionAssets(doc.attachments);
  return Response.json({ ok: true });
}
