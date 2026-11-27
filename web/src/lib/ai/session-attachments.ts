import "server-only";

import fs from "node:fs/promises";
import path from "node:path";

import { dataProfile } from "@/lib/data-profile";
import { resolveStored } from "@/lib/files/stored-path";
import { prisma } from "@/lib/prisma";

/**
 * 会话附件层（writer 与课程共用，服务端）：附件条目存 StatementDoc.attachments /
 * LearnChatThread.attachments（JSON 列），跨轮可见。文档存提取文本快照（模型经
 * read_attachment 工具按需取），图片存 chat-tmp 压缩资产（每轮全量注入，超阈值批量压缩）。
 * 存留由引用计数管理：发送 bump、编辑重发摘除归零即删；× 强制摘除无视 refs。
 * 条目形状、key 推导与纯函数在 session-attachments-shared（客户端也从那里取解析函数）。
 */

import {
  CHAT_TMP_TTL_DAYS,
  IMAGE_COMPACT_KEEP,
  IMAGE_COMPACT_THRESHOLD,
  type SessionAttachment,
  parseAttachments,
  serializeAttachments,
} from "./session-attachments-shared";

export * from "./session-attachments-shared";

/** chat-tmp 内相对路径 → 上传根下的绝对路径；非 chat-tmp 前缀或带穿越符返回 null */
export function resolveChatTmp(assetPath: string): string | null {
  const norm = assetPath.replace(/\\/g, "/").trim();
  if (!/^chat-tmp\/[A-Za-z0-9._-]+$/.test(norm)) return null;
  return resolveStored(norm);
}

/** 读 chat-tmp 资产（注入与 GET 端点共用）；丢失返回 null */
export async function readChatTmpAsset(assetPath: string): Promise<Buffer | null> {
  const abs = resolveChatTmp(assetPath);
  if (!abs) return null;
  try {
    return await fs.readFile(abs);
  } catch {
    return null;
  }
}

async function deleteAsset(assetPath?: string): Promise<void> {
  if (!assetPath) return;
  const abs = resolveChatTmp(assetPath);
  if (abs) await fs.rm(abs, { force: true }).catch(() => null);
}

/** 编辑重发：被剔除轮引用过的 key 里，不在本轮载荷的逐个 refs--；归零即摘除条目并删资产。
 *  返回被摘除的名字清单（供 toast「已移出本会话附件」） */
export async function dropRefs(
  list: SessionAttachment[],
  prevKeys: string[],
  currentKeys: string[],
): Promise<{ list: SessionAttachment[]; removed: string[] }> {
  const next = [...list];
  const removed: string[] = [];
  const cur = new Set(currentKeys);
  for (const key of new Set(prevKeys)) {
    if (cur.has(key)) continue;
    const idx = next.findIndex((e) => e.key === key);
    if (idx < 0) continue;
    const entry = next[idx];
    entry.refs -= 1;
    if (entry.refs <= 0) {
      await deleteAsset(entry.assetPath);
      next.splice(idx, 1);
      removed.push(entry.name);
    }
  }
  return { list: next, removed };
}

/** 附件栏 × 强制摘除：无视 refs 直接移除条目 + 删资产 */
export async function removeEntryForce(list: SessionAttachment[], key: string): Promise<{ list: SessionAttachment[]; removedName: string | null }> {
  const idx = list.findIndex((e) => e.key === key);
  if (idx < 0) return { list, removedName: null };
  const entry = list[idx];
  await deleteAsset(entry.assetPath);
  const next = [...list];
  next.splice(idx, 1);
  return { list: next, removedName: entry.name };
}

/** 图片压缩：存活图 > 阈值 → 按锚定时间清最老回 KEEP 张（当轮 key 永不参与）。
 *  被清条目 cleared=true 留占位、资产即删，返回名字清单供 toast */
export async function compactImages(
  list: SessionAttachment[],
  currentKeys: string[],
): Promise<{ list: SessionAttachment[]; cleared: string[] }> {
  const aliveImages = list.filter((e) => e.kind === "image" && !e.cleared);
  if (aliveImages.length <= IMAGE_COMPACT_THRESHOLD) return { list, cleared: [] };
  const cur = new Set(currentKeys);
  const evictable = aliveImages
    .filter((e) => !cur.has(e.key))
    .sort((a, b) => (a.touchedAt < b.touchedAt ? -1 : 1));
  const victims = evictable.slice(0, aliveImages.length - IMAGE_COMPACT_KEEP);
  const next = [...list];
  const cleared: string[] = [];
  for (const v of victims) {
    const idx = next.findIndex((e) => e.key === v.key);
    if (idx < 0) continue;
    await deleteAsset(v.assetPath);
    next[idx] = { ...v, cleared: true, assetPath: undefined };
    cleared.push(v.name);
  }
  return { list: next, cleared };
}

/** 会话删除连带清 chat-tmp 资产；hash 去重的图片仍被其它会话引用时保留 */
export async function purgeSessionAssets(raw: string | null | undefined): Promise<void> {
  const assets = [...new Set(parseAttachments(raw).map((entry) => entry.assetPath).filter((assetPath): assetPath is string => !!assetPath))];
  if (!assets.length) return;
  const [docs, threads] = await Promise.all([
    prisma.statementDoc.findMany({ select: { attachments: true } }),
    prisma.learnChatThread.findMany({ select: { attachments: true } }),
  ]);
  const referenced = new Set(
    [...docs, ...threads].flatMap((row) => parseAttachments(row.attachments).map((entry) => entry.assetPath).filter((assetPath): assetPath is string => !!assetPath)),
  );
  await Promise.all(assets.filter((assetPath) => !referenced.has(assetPath)).map(deleteAsset));
}

let lastSweepAt = 0;

/** TTL 扫描（挂请求路径、10 分钟节流，无后台定时器）：
 *  ① 条目 touchedAt 超 7 天 → 删资产（条目保留，注入时按「文件已过期」处理）
 *  ② 没有任何条目引用且文件 mtime 超 7 天 → 删（会话已删/崩溃遗留的孤儿） */
export async function sweepChatTmp(force = false): Promise<void> {
  if (!force && Date.now() - lastSweepAt < 10 * 60 * 1000) return;
  lastSweepAt = Date.now();
  try {
    const [docs, threads] = await Promise.all([
      prisma.statementDoc.findMany({ select: { id: true, attachments: true } }),
      prisma.learnChatThread.findMany({ select: { id: true, attachments: true } }),
    ]);
    const cutoff = Date.now() - CHAT_TMP_TTL_DAYS * 86400000;
    const referenced = new Map<string, number>();
    const updates: Promise<unknown>[] = [];
    const expireIn = (raw: string): { raw: string; changed: boolean } => {
      const list = parseAttachments(raw);
      let changed = false;
      for (const e of list) {
        if (!e.assetPath) continue;
        const t = Date.parse(e.touchedAt || "");
        referenced.set(e.assetPath, Math.max(referenced.get(e.assetPath) ?? 0, Number.isFinite(t) ? t : Date.now()));
        if (Number.isFinite(t) && t < cutoff) {
          void deleteAsset(e.assetPath);
          e.assetPath = undefined;
          changed = true;
        }
      }
      return { raw: changed ? serializeAttachments(list) : raw, changed };
    };
    for (const d of docs) {
      const { raw, changed } = expireIn(d.attachments);
      if (changed) updates.push(prisma.statementDoc.update({ where: { id: d.id }, data: { attachments: raw } }));
    }
    for (const t of threads) {
      const { raw, changed } = expireIn(t.attachments);
      if (changed) updates.push(prisma.learnChatThread.update({ where: { id: t.id }, data: { attachments: raw } }));
    }
    await Promise.all(updates);
    // 孤儿文件：不在任何条目里且 mtime 超期
    const root = path.resolve(dataProfile.uploadRoot, "chat-tmp");
    const names = await fs.readdir(root).catch(() => []);
    await Promise.all(
      names
        .filter((n) => !referenced.has(`chat-tmp/${n}`))
        .map(async (n) => {
          const st = await fs.stat(path.join(root, n)).catch(() => null);
          if (st && st.mtimeMs < cutoff) await fs.rm(path.join(root, n), { force: true }).catch(() => null);
        }),
    );
  } catch {
    // 扫描失败不打扰请求主流程
  }
}
