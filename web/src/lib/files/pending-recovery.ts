import "server-only";

import fs from "node:fs/promises";
import path from "node:path";

import { dataProfile } from "@/lib/data-profile";
import { prisma } from "@/lib/prisma";
import { pruneUnreferencedFigures } from "@/features/courses/server/mapping-content";

/**
 * 临时文件恢复（服务启动时调用一次）：课件覆盖与生成插图都先写 `<正式名>.pending`、数据库提交后再改名，
 * 进程在两步之间崩溃就会留下 .pending。规则：
 * - 数据库已引用正式名且正式文件缺失 → 把对应 pending 改名补齐；
 * - 数据库仍指向旧文件、或该行已不存在 → pending 无人引用，删除。
 * 只在 uploads/learn/<courseId>/ 下扫描，其他目录不碰。
 */
export async function recoverPendingFiles(): Promise<{ renamed: string[]; removed: string[] }> {
  const root = path.resolve(dataProfile.uploadRoot);
  const learnRoot = path.join(root, "learn");
  const renamed: string[] = [];
  const removed: string[] = [];
  let courseDirs: string[];
  try {
    courseDirs = (await fs.readdir(learnRoot, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => path.join(learnRoot, d.name));
  } catch {
    return { renamed, removed };
  }
  const pendings: string[] = [];
  for (const dir of courseDirs) {
    for (const name of await fs.readdir(dir).catch(() => [] as string[])) {
      if (name.endsWith(".pending")) pendings.push(path.join(dir, name));
    }
  }
  if (!pendings.length) return { renamed, removed };

  const referenced = new Set(
    (await prisma.learnFile.findMany({ select: { storedPath: true } })).map((r) => r.storedPath.replace(/\\/g, "/").toLowerCase()),
  );
  for (const abs of pendings) {
    const finalAbs = abs.slice(0, -".pending".length);
    const rel = path.relative(root, finalAbs).replace(/\\/g, "/").toLowerCase();
    const finalExists = await fs
      .stat(finalAbs)
      .then(() => true)
      .catch(() => false);
    if (referenced.has(rel) && !finalExists) {
      await fs.rename(abs, finalAbs);
      renamed.push(rel);
    } else {
      await fs.rm(abs, { force: true });
      removed.push(`${rel}.pending`);
    }
  }
  return { renamed, removed };
}

/**
 * 孤儿插图清理（启动恢复的第二步，插图直接落库后的兜底）：
 * - 数据库里没有被正文 / 任何版本引用的插图行 → 删行删盘（生成进程崩溃遗留，引用计数与运行结束时同一口径）；
 * - 磁盘上有、数据库没有对应行的图文件 → 删盘（写盘后建行前崩溃）。
 */
export async function pruneOrphanFigures(): Promise<{ rows: number; files: number }> {
  const root = path.resolve(dataProfile.uploadRoot);
  const learnRoot = path.join(root, "learn");
  let courseDirs: string[];
  try {
    courseDirs = (await fs.readdir(learnRoot, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => path.join(learnRoot, d.name));
  } catch {
    return { rows: 0, files: 0 };
  }
  let rows = 0;
  let files = 0;
  for (const dir of courseDirs) {
    const courseId = Number(path.basename(dir));
    if (!Number.isInteger(courseId)) continue;
    rows += await pruneUnreferencedFigures(courseId).catch(() => 0);
    // 保留集合 = 该课程所有 kind 的行（figure / courseware / 任何将来新增），不只 figure——
    // 课件主文件与插图在同一目录，漏掉任何 kind 都会把在用文件当孤儿删掉
    const stored = new Set(
      (
        await prisma.learnFile.findMany({ where: { courseId }, select: { storedPath: true, ext: true } })
      ).map((r) => `${r.storedPath.replace(/\\/g, "/")}|${r.ext.toLowerCase()}`),
    );
    for (const name of await fs.readdir(dir).catch(() => [] as string[])) {
      const ext = path.extname(name).slice(1).toLowerCase();
      // 盘扫只计数不删除：无行图文件只可能来自写盘与建行之间的崩溃窗口（极小），
      // 而误删在用文件的代价不可逆（2026-11-25 曾把 4 份课件 PDF 全部删光）——宁留勿删
      if (["bmp", "png", "jpg", "jpeg", "webp", "gif"].includes(ext)) {
        const rel = `learn/${courseId}/${name}`.toLowerCase();
        if (!stored.has(`${rel}|${ext}`)) files += 1;
      }
    }
  }
  return { rows, files };
}
