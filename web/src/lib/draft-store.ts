/**
 * 草稿存储客户端（路线 A：草稿进服务端专用库 data/drafts.db，与主库隔离）。
 * 三处草稿共用：AI 文书正文（statement-doc-<docId>）、邮件撰写栏（mail-<advisorId>）、对话输入框（composer）。
 */

export type DraftFileMeta = { ord: number; name: string; type: string; size: number };

export async function saveDraft(key: string, data: unknown, files: File[] = []): Promise<void> {
  try {
    const fd = new FormData();
    fd.set("key", key);
    fd.set("data", JSON.stringify(data));
    for (const f of files) fd.append("files", f, f.name);
    await fetch("/api/drafts", { method: "PUT", body: fd });
  } catch {}
}

export async function loadDraft<T>(key: string): Promise<{ data: T; files: File[] } | null> {
  try {
    const res = await fetch(`/api/drafts?key=${encodeURIComponent(key)}`, { cache: "no-store" });
    const j = await res.json();
    if (!j?.ok || !j.draft) return null;
    const files = await Promise.all(
      ((j.draft.files ?? []) as DraftFileMeta[]).map(async (f) => {
        const bin = await fetch(`/api/drafts?key=${encodeURIComponent(key)}&file=1&ord=${f.ord}`);
        const blob = await bin.blob();
        return new File([blob], f.name, { type: f.type });
      }),
    );
    return { data: j.draft.data as T, files };
  } catch {
    return null;
  }
}

export async function clearDraft(key: string): Promise<void> {
  try {
    await fetch(`/api/drafts?key=${encodeURIComponent(key)}`, { method: "DELETE" });
  } catch {}
}
