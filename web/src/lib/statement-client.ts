/** statement 前端 fetch 层：编辑器与面板的 /api/statement/* 调用集中在此，组件不手拼请求体 */
import type { CommitRow, DocRow } from "@/lib/statement";

/** 落库载荷：对话轮 persist 与手动 save 共用；lastAction 不传 = 不动。
    patch/additions/deletions = 客户端按规范块序列算好的 diff（服务端只存不算）；
    recordCommit = 客户端判定的「有无 diff」，false 时服务端只更新正文不记节点 */
export type SavePayload = {
  id: number | null;
  scene: string;
  title: string;
  content: string;
  facts: Record<string, unknown>;
  messages?: unknown[];
  messageIndex?: number;
  advisorId: number | null;
  targetId: number | null;
  lastAction?: string;
  patch?: unknown[];
  additions?: number;
  deletions?: number;
  recordCommit?: boolean;
};

export async function fetchDocs(): Promise<DocRow[]> {
  const res = await fetch("/api/statement/docs");
  const j = await res.json();
  if (!j.ok || !Array.isArray(j.docs)) throw new Error(String(j.error ?? "bad payload"));
  return j.docs as DocRow[];
}

export async function fetchCommits(docId: number): Promise<{ commits: CommitRow[]; headId: number | null }> {
  const res = await fetch(`/api/statement/commits?docId=${docId}`);
  const j = await res.json();
  if (!j.ok) throw new Error(String(j.error ?? "加载版本失败"));
  return { commits: (j.commits ?? []) as CommitRow[], headId: j.headId ?? null };
}

/** 建档 / 对话轮落库 / 手动保存同一个 POST；返回 api json（网络失败回 { ok: false }） */
export function saveDoc(payload: SavePayload) {
  return postDoc(payload);
}

/** 动作型 POST：archive / unarchive / rename(title) / pin / unpin */
export function docAction(id: number, action: string, extra: Record<string, unknown> = {}) {
  return postDoc({ id, action, ...extra });
}

/** 恢复正文到目标节点（恢复本身记一条 commit，可携带对话事件行落库）；
    diff 由客户端算好上送，内容一致（空 diff）时服务端只移动 HEAD 不记节点 */
export function restoreDoc(
  id: number,
  targetCommitId: number,
  diff: { patch: unknown[]; additions: number; deletions: number },
  messages?: unknown[],
  messageIndex?: number,
) {
  return postDoc({ id, action: "restore", targetCommitId, ...diff, messages, messageIndex });
}

export async function deleteDoc(id: number) {
  await fetch(`/api/statement/docs?id=${id}`, { method: "DELETE" });
}

async function postDoc(payload: unknown) {
  return fetch("/api/statement/docs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
    .then((r) => r.json())
    .catch(() => ({ ok: false, error: "网络错误" }));
}
