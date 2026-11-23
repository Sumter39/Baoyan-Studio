import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

import { dataProfile } from "@/lib/data-profile";

/**
 * 草稿专用库（data/drafts.db）：与主库 app.db 完全隔离的一张键值表 + 附件 BLOB 表。
 * 只存「未正式落库」的编辑内容，随 data/ 目录打包与忽略；主库的正式数据永远不进这里。
 */

const dbFile = path.join(dataProfile.root, "drafts.db");
fs.mkdirSync(path.dirname(dbFile), { recursive: true });

const db = new Database(dbFile);
db.pragma("journal_mode = WAL");

db.exec(`
  CREATE TABLE IF NOT EXISTS draft (
    key         TEXT PRIMARY KEY,
    data        TEXT NOT NULL,
    updated_at  INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS draft_file (
    draft_key TEXT NOT NULL,
    ord       INTEGER NOT NULL,
    name      TEXT NOT NULL,
    type      TEXT NOT NULL,
    size      INTEGER NOT NULL,
    blob      BLOB NOT NULL,
    PRIMARY KEY (draft_key, ord)
  );
`);

export type DraftFileMeta = { ord: number; name: string; type: string; size: number };
export type DraftFileBlob = { name: string; type: string; blob: Buffer };

export function getDraft(key: string): { data: unknown; files: DraftFileMeta[] } | null {
  const row = db.prepare("SELECT data FROM draft WHERE key = ?").get(key) as { data: string } | undefined;
  if (!row) return null;
  let data: unknown = null;
  try {
    data = JSON.parse(row.data);
  } catch {
    data = null;
  }
  const files = db.prepare("SELECT ord, name, type, size FROM draft_file WHERE draft_key = ? ORDER BY ord").all(key) as DraftFileMeta[];
  return { data, files };
}

export function getDraftFileBlob(key: string, ord: number): DraftFileBlob | null {
  const row = db.prepare("SELECT name, type, blob FROM draft_file WHERE draft_key = ? AND ord = ?").get(key, ord) as
    | { name: string; type: string; blob: Buffer }
    | undefined;
  return row ?? null;
}

export function putDraft(key: string, data: unknown, files: DraftFileBlob[]): void {
  const tx = db.transaction(() => {
    db.prepare(
      "INSERT INTO draft (key, data, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at",
    ).run(key, JSON.stringify(data), Date.now());
    db.prepare("DELETE FROM draft_file WHERE draft_key = ?").run(key);
    const ins = db.prepare("INSERT INTO draft_file (draft_key, ord, name, type, size, blob) VALUES (?, ?, ?, ?, ?, ?)");
    for (const [i, f] of files.entries()) ins.run(key, i, f.name, f.type, f.blob.length, f.blob);
  });
  tx();
}

export function deleteDraft(key: string): void {
  const tx = db.transaction(() => {
    db.prepare("DELETE FROM draft WHERE key = ?").run(key);
    db.prepare("DELETE FROM draft_file WHERE draft_key = ?").run(key);
  });
  tx();
}
