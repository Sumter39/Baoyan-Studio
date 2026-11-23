import { createHash } from "node:crypto";

/** 会话附件的纯数据层（前后端共用）：条目形状、key 推导、引用计数与清单拼装。
 *  不含任何服务端依赖（客户端 use-docs 也从这里取解析函数）；资产删改与 TTL 在 session-attachments.ts。 */

export type SessionAttachmentKind = "doc" | "image";

/** 会话附件条目（JSON 列的元素；快照语义——名字与文本是添加时刻的，库内变更不跟随） */
export type SessionAttachment = {
  /** m<库内 id> | a<压缩后内容 hash> | h<提取文本 hash>；同 key 去重 */
  key: string;
  name: string;
  ext: string;
  kind: SessionAttachmentKind;
  /** doc：提取文本快照（read_attachment 的数据源） */
  text?: string;
  /** image：chat-tmp 内资产相对路径（相对上传根）；库内图片没有（注入时按 sourceId 读盘） */
  assetPath?: string;
  /** 库内文件 id（材料库 / 课件）：注入与兜底重提用 */
  sourceId?: number;
  /** 文件字节大小（添加时由卡片带来，展示用；不参与 key 判同） */
  size?: number;
  /** 被几轮引用；归零即自动摘除 */
  refs: number;
  /** 首次附上的消息锚（writer = 消息 uuid，course = c<消息行 id>）：图片锚定原轮注入位 */
  turnAnchor?: string;
  /** 被图片压缩清除（清单留占位，资产已删；复活 = 重新提供） */
  cleared?: boolean;
  /** 最近一次被注入的时间（TTL touch-on-use，prompt 构建时刷新） */
  touchedAt: string;
};

/** 前端展示 / start 帧下发形状（不含正文；assetPath/sourceId/size 供附件卡展示与点击预览分派） */
export type SessionAttachmentView = {
  key: string;
  name: string;
  ext: string;
  kind: SessionAttachmentKind;
  /** 文件字节大小（添加时由卡片带来）：附件卡副行「EXT 大小」用 */
  size?: number;
  /** 图片条目的 chat-tmp 资产路径（预览走 asset GET；库内图片没有，按 sourceId 走文件接口） */
  assetPath?: string;
  /** 库内文件 id（材料库/课件）：预览与兜底重提用 */
  sourceId?: number;
  cleared?: boolean;
};

/** 发送载荷 → bump 的增量（key 由服务端从载荷内容推导） */
export type AttachmentAdd = {
  key: string;
  name: string;
  ext: string;
  kind: SessionAttachmentKind;
  text?: string;
  assetPath?: string;
  sourceId?: number;
  size?: number;
};

/** 图片注入：存活图每轮全带，>12 张触发一次性压缩清最老回 4（当轮新图永不参与清除） */
export const IMAGE_COMPACT_THRESHOLD = 12;
export const IMAGE_COMPACT_KEEP = 4;
/** 文档条目上限（超出提示手动摘；文档无每轮 token 成本，不做自动清除） */
export const SESSION_DOC_MAX = 4;
/** chat-tmp 资产 TTL：条目 touchedAt 超 7 天即删资产 */
export const CHAT_TMP_TTL_DAYS = 7;

export function hashHex(input: string | Buffer): string {
  return createHash("sha256").update(input).digest("hex").slice(0, 24);
}

/** 文档条目 key：库内件 m<id>（改名不算新）；本地件 h<提取文本 hash>（纯格式调整不算新）；
 *  空文本兜底按 名|ext hash（同内容不同名的空文件极少见，接受按名判同） */
export function docKey(input: { id?: number; name: string; ext: string; text?: string }): string {
  if (input.id != null) return `m${input.id}`;
  return `h${hashHex(input.text ? input.text : `${input.name}|${input.ext}`)}`;
}


/** 图片条目 key：a<压缩后内容 hash>——与资产文件名同源（文件名即 hash），去重从文件层贯通到条目层 */
export function imageKeyFromPath(assetPath: string): string {
  const base = assetPath.split("/").pop() ?? "";
  return `a${base.replace(/\.[^.]+$/, "")}`;
}

export function parseAttachments(raw: string | null | undefined): SessionAttachment[] {
  if (!raw) return [];
  try {
    const list = JSON.parse(raw) as unknown;
    if (!Array.isArray(list)) return [];
    return list.filter(
      (e): e is SessionAttachment =>
        !!e && typeof e === "object" && typeof (e as SessionAttachment).key === "string" && typeof (e as SessionAttachment).name === "string",
    );
  } catch {
    return [];
  }
}

export function serializeAttachments(list: SessionAttachment[]): string {
  return JSON.stringify(list);
}

export function toView(list: SessionAttachment[]): SessionAttachmentView[] {
  return list.map(({ key, name, ext, kind, size, assetPath, sourceId, cleared }) => ({
    key,
    name,
    ext,
    kind,
    ...(size != null ? { size } : {}),
    ...(assetPath ? { assetPath } : {}),
    ...(sourceId != null ? { sourceId } : {}),
    ...(cleared ? { cleared: true } : {}),
  }));
}

/** 发送：载荷内每个 key refs++（新条目建档，turnAnchor = 本轮消息锚）。
 *  快照刷新：同一 key 再次添加（重新提供）时名字/文本/资产以最新为准 */
export function bumpEntries(
  list: SessionAttachment[],
  adds: AttachmentAdd[],
  turnAnchor: string,
): { list: SessionAttachment[]; addedKeys: string[] } {
  const now = new Date().toISOString();
  const next = [...list];
  const addedKeys: string[] = [];
  for (const add of adds) {
    const existing = next.find((e) => e.key === add.key);
    if (!existing) {
      addedKeys.push(add.key);
      next.push({
        key: add.key,
        name: add.name,
        ext: add.ext,
        kind: add.kind,
        ...(add.text ? { text: add.text } : {}),
        ...(add.assetPath ? { assetPath: add.assetPath } : {}),
        ...(add.sourceId != null ? { sourceId: add.sourceId } : {}),
        ...(add.size != null ? { size: add.size } : {}),
        refs: 1,
        turnAnchor,
        touchedAt: now,
      });
      continue;
    }
    existing.refs += 1;
    existing.touchedAt = now;
    existing.name = add.name;
    existing.ext = add.ext;
    if (add.text) existing.text = add.text;
    if (add.assetPath) existing.assetPath = add.assetPath;
    if (add.size != null) existing.size = add.size;
    if (existing.cleared && (add.text || add.assetPath)) {
      // 重新提供：复活条目（换新锚、清占位）
      existing.cleared = undefined;
      existing.turnAnchor = turnAnchor;
    }
  }
  return { list: next, addedKeys };
}

/** prompt 构建时的 touch-on-use：被注入条目刷新 touchedAt（窗口内资产永不过期） */
export function touchEntries(list: SessionAttachment[], keys: string[]): SessionAttachment[] {
  const now = new Date().toISOString();
  const set = new Set(keys);
  return list.map((e) => (set.has(e.key) ? { ...e, touchedAt: now } : e));
}

/** 附件清单（prompt 注入用，放请求末尾——每轮会变的内容绝不进 system，缓存铁律） */
export function buildAttachmentRoster(
  tag: string,
  lead: string,
  list: SessionAttachment[],
  expiredImageKeys: string[] = [],
): string | null {
  if (!list.length) return null;
  const expired = new Set(expiredImageKeys);
  const nameCount = new Map<string, number>();
  for (const e of list) nameCount.set(e.name, (nameCount.get(e.name) ?? 0) + 1);
  const lines = list.map((e, i) => {
    const dup = (nameCount.get(e.name) ?? 0) > 1 ? "（同名）" : "";
    if (e.kind === "image") {
      if (e.cleared) return `${i + 1}. ${e.name}${dup}（图片，已清除，需要请重新提供）`;
      if (expired.has(e.key)) return `${i + 1}. ${e.name}${dup}（图片，文件已过期，需要请重新提供）`;
      return `${i + 1}. ${e.name}${dup}（图片，已随消息提供）`;
    }
    return `${i + 1}. ${e.name}${dup}（${e.ext.toUpperCase() || "文档"}，正文用 read_attachment 获取）`;
  });
  return `<${tag}>\n${lead}\n${lines.join("\n")}\n</${tag}>`;
}

