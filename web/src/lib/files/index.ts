import "server-only";

import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

import { dataProfile } from "@/lib/data-profile";
import { deriveGroup } from "@/lib/files/derive";
import { prisma } from "@/lib/prisma";
import { resolveStored, toStoredPath } from "@/lib/files/stored-path";

// 上传根由数据档案决定（real / mock 各自一份），仍在 Next 项目目录之外，
// 避免 Turbopack 文件监听扫描上传文件（Word 转换的临时文件会导致 panic）
export const UPLOAD_ROOT = dataProfile.uploadRoot;
const MAX_LEN = 60;

export function stripExt(name: string) {
  const i = name.lastIndexOf(".");
  return i > 0 ? name.slice(0, i) : name;
}

export function extOf(name: string) {
  const i = name.lastIndexOf(".");
  return i > 0 ? name.slice(i + 1).toLowerCase() : "";
}

/** 组名合法化：去掉路径非法字符，限长 */
export function sanitizeGroupName(name: string) {
  return name.replace(/[\\/:*?"<>|]/g, "_").trim().slice(0, MAX_LEN);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Windows 下目录/文件可能被占用导致 EPERM，重试几次 */
async function renameSafe(from: string, to: string) {
  for (let i = 0; ; i++) {
    try {
      await fs.rename(from, to);
      return;
    } catch (e) {
      if (i >= 3) throw e;
      await sleep(300);
    }
  }
}

export function sha256(buf: Buffer | string) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

export function groupDir(category: string, group: string) {
  return path.join(UPLOAD_ROOT, category, group);
}

/** 组内同名文件命名：base.ext */
function sourceFileName(group: string, ext: string) {
  return `${group}.${ext}`;
}

export async function exists(p: string) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

async function uniqueGroup(category: string, base: string) {
  let name = base;
  for (let i = 1; ; i++) {
    const dup = await prisma.material.findFirst({
      where: { category, group: name, kind: "source" },
      select: { id: true },
    });
    if (!dup) return name;
    name = `${base}(${i})`;
  }
}

/** 上传为新组：唯一化组名 → 建目录 → 存源文件 → 建行 → 尝试派生 */
export async function uploadAsGroup(category: string, file: File) {
  const ext = extOf(file.name);
  const base = sanitizeGroupName(stripExt(file.name)) || "未命名";
  const group = await uniqueGroup(category, base);
  const dir = groupDir(category, group);
  await fs.mkdir(dir, { recursive: true });

  const fileName = sourceFileName(group, ext);
  const abs = path.join(dir, fileName);
  const buffer = Buffer.from(await file.arrayBuffer());
  await fs.writeFile(abs, buffer);
  const hash = sha256(buffer);
  const rel = toStoredPath(abs);

  // 新组排到最前
  const minOrder = await prisma.material.aggregate({
    where: { category },
    _min: { sortOrder: true },
  });
  const sortOrder = (minOrder._min.sortOrder ?? 0) - 1;

  const source = await prisma.material.create({
    data: {
      category,
      group,
      kind: "source",
      name: fileName,
      path: rel,
      storedPath: rel,
      ext,
      size: file.size,
      hash,
      sortOrder,
    },
  });

  const derive = await deriveGroup(category, group, hash);
  return { groupId: source.id, group, derive };
}

/** 覆盖更新组内源文件：替换文件与哈希，派生文件标记已过期（不删除） */
export async function replaceSource(category: string, group: string, file: File) {
  const ext = extOf(file.name);
  const dir = groupDir(category, group);
  await fs.mkdir(dir, { recursive: true });

  const source = await prisma.material.findFirst({
    where: { category, group, kind: "source" },
  });
  if (!source) throw new Error("组不存在");

  // 删除旧源文件（扩展名可能变化）
  const oldAbs = resolveStored(source.storedPath);
  if (oldAbs) await fs.rm(oldAbs, { force: true });

  const fileName = sourceFileName(group, ext);
  const abs = path.join(dir, fileName);
  const buffer = Buffer.from(await file.arrayBuffer());
  await fs.writeFile(abs, buffer);
  const hash = sha256(buffer);
  const rel = toStoredPath(abs);

  await prisma.material.update({
    where: { id: source.id },
    data: {
      name: fileName,
      path: rel,
      storedPath: rel,
      ext,
      size: file.size,
      hash,
    },
  });

  // 派生文件标记已过期（保留文件，不删除）
  await prisma.material.updateMany({
    where: { category, group, kind: { not: "source" } },
    data: { stale: true },
  });
  return { hash };
}

/** 拖拽排序：按给定顺序（组内 source 行 id）重写各组的 sortOrder */
export async function reorderGroups(category: string, orderedIds: number[]) {
  for (let i = 0; i < orderedIds.length; i++) {
    const src = await prisma.material.findUnique({ where: { id: orderedIds[i] } });
    if (!src || src.kind !== "source") continue;
    await prisma.material.updateMany({
      where: { category, group: src.group },
      data: { sortOrder: i },
    });
  }
}

/** 组重命名：直接重命名整个文件夹，再改组内文件名，最后同步数据库 */
export async function renameGroup(category: string, oldGroup: string, newRaw: string) {
  const newGroup = sanitizeGroupName(newRaw);
  if (!newGroup) throw new Error("名称不能为空");
  if (newGroup === oldGroup) return;

  const dup = await prisma.material.findFirst({
    where: { category, group: newGroup, kind: "source" },
    select: { id: true },
  });
  if (dup) throw new Error("已存在同名文件");

  const rows = await prisma.material.findMany({ where: { category, group: oldGroup } });
  if (rows.length === 0) throw new Error("组不存在");

  const oldDir = groupDir(category, oldGroup);
  const newDir = groupDir(category, newGroup);

  // 目标遗留的空目录先清掉，避免目录改名被占用
  if (await exists(newDir)) {
    const left = await fs.readdir(newDir);
    if (left.length === 0) await fs.rmdir(newDir);
  }

  // 1. 整体重命名文件夹本身（原子操作，旧目录不会残留）
  if (await exists(oldDir)) await renameSafe(oldDir, newDir);

  // 2. 组内文件按新组名改名；失败则把目录改回去，保持一致
  try {
    for (const row of rows) {
      if (!row.storedPath) continue;
      const oldAbs = path.join(newDir, path.basename(row.storedPath));
      let newAbs: string;
      if (row.kind === "source") newAbs = path.join(newDir, sourceFileName(newGroup, row.ext));
      else if (row.kind === "pdf") newAbs = path.join(newDir, `${newGroup}.pdf`);
      else newAbs = path.join(newDir, `${newGroup}_image-${String(row.pageNo).padStart(2, "0")}.png`);
      if ((await exists(oldAbs)) && oldAbs !== newAbs) await renameSafe(oldAbs, newAbs);
    }
  } catch (e) {
    if ((await exists(newDir)) && !(await exists(oldDir))) {
      await renameSafe(newDir, oldDir).catch(() => {});
    }
    throw e;
  }

  // 3. 同步数据库行（路径按新组名整体重建，而不是只替换目录部分——文件名也会变）
  for (const row of rows) {
    const name =
      row.kind === "source"
        ? sourceFileName(newGroup, row.ext)
        : row.kind === "pdf"
          ? `${newGroup}.pdf`
          : `${newGroup}_image-${String(row.pageNo).padStart(2, "0")}.png`;
    // 占位行（无文件）保持空路径
    const rel = row.storedPath ? toStoredPath(path.join(newDir, name)) : "";
    await prisma.material.update({
      where: { id: row.id },
      data: {
        group: newGroup,
        name,
        path: rel,
        storedPath: rel,
      },
    });
  }
}

/** 删除整个文件组：磁盘目录与全部 DB 行一并移除，不可恢复 */
export async function deleteGroup(category: string, group: string) {
  const rows = await prisma.material.findMany({ where: { category, group } });
  if (rows.length === 0) throw new Error("组不存在");
  await fs.rm(groupDir(category, group), { recursive: true, force: true });
  await prisma.material.deleteMany({ where: { category, group } });
}
