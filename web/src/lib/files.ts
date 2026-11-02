import "server-only";

import { execFile, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { prisma } from "@/lib/prisma";

const execFileAsync = promisify(execFile);

// 存储在 Next 项目目录之外，避免 Turbopack 文件监听扫描上传文件（Word 转换的临时文件会导致 panic）
export const UPLOAD_ROOT = path.resolve(
  process.cwd(),
  process.env.UPLOAD_DIR ?? "../data/uploads",
);
const MAX_LEN = 60;
const PY = process.env.PYMUPDF_PYTHON ?? "D:\\Code_Software\\anaconda3\\python.exe";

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

async function exists(p: string) {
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

/** PowerShell 单引号转义 */
const psq = (s: string) => s.replace(/'/g, "''");

/**
 * docx → pdf 的全局串行锁。
 * Word COM 是单实例，且转换脚本开头会 Stop-Process 掉所有 WINWORD，
 * 两个转换同时跑会互相杀进程 → 必须排队，一个接一个。
 * 链式 Promise 挂在 globalThis 上，dev 热更新换模块也不丢。
 */
const g = globalThis as unknown as { __wordChain?: Promise<unknown> };
function withWordLock<T>(fn: () => Promise<T>): Promise<T> {
  const prev = g.__wordChain ?? Promise.resolve();
  const run = prev.then(fn, fn);
  g.__wordChain = run.catch(() => {});
  return run;
}

/** docx → pdf：Word COM 内联执行（逻辑已嵌入，不再依赖外部 .ps1） */
async function docxToPdf(srcAbs: string, outAbs: string) {
  // Word COM 处理不了长路径：组名够长时（实测 137 字符）会直接报「Word 未能引发事件」。
  // 先把源复制到系统临时目录用短文件名转换，成功后再搬回目标位置。
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "derive-"));
  const tmpSrc = path.join(tmpDir, `in${path.extname(srcAbs) || ".docx"}`);
  const tmpOut = path.join(tmpDir, "out.pdf");
  try {
    await fs.copyFile(srcAbs, tmpSrc);
    // 必须用 promisify 版本：裸 exec 返回 ChildProcess，await 它不会等待命令结束
    const code =
      "$z=Get-Process WINWORD -ErrorAction SilentlyContinue;" +
      "if($z){$z|Stop-Process -Force; Start-Sleep -Milliseconds 600};" +
      "$w=$null;" +
      "for($i=0;$i -lt 3;$i++){try{$w=New-Object -ComObject Word.Application; break}catch{Start-Sleep -Seconds 1}};" +
      "if(-not $w){exit 1};" +
      "$w.Visible=$false;$w.DisplayAlerts=0;" +
      `try{$d=$w.Documents.Open('${psq(tmpSrc)}',$false,$true);` +
      `$d.SaveAs([ref]'${psq(tmpOut)}',[ref]17);$d.Close($false)}finally{$w.Quit()}`;
    await withWordLock(() =>
      execFileAsync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", code], {
        timeout: 90_000,
      }),
    );
    if (!(await exists(tmpOut))) throw new Error("Word 转换未产出文件");
    await fs.mkdir(path.dirname(outAbs), { recursive: true });
    await fs.copyFile(tmpOut, outAbs);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}

/** pdf → 每页 png：PyMuPDF 内联执行（逻辑已嵌入，不再依赖外部 .py）。
 * 逐页 stdout 回报进度，前端才能显示「第几页 / 共几页」——一次性批量出图的话，
 * 所有页在毫秒内同时完成，轮询根本抓不到中间值。
 */
async function pdfToImages(
  pdfAbs: string,
  dir: string,
  group: string,
  onPage?: (done: number, total: number) => void,
) {
  await fs.mkdir(dir, { recursive: true });
  const code = [
    "import sys,fitz",
    "d=fitz.open(sys.argv[1])",
    "print(len(d),flush=True)",
    "for i in range(len(d)):",
    "    d[i].get_pixmap(dpi=150).save(sys.argv[2]+'/'+sys.argv[3]+'_image-'+str(i+1).zfill(2)+'.png')",
    "    print(i+1,flush=True)",
  ].join("\n");

  return new Promise<number>((resolve, reject) => {
    const proc = spawn(PY, ["-u", "-c", code, pdfAbs, dir, group]);
    let total = 0;
    let buf = "";
    let err = "";
    proc.stdout.on("data", (chunk: Buffer) => {
      buf += chunk.toString();
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      for (const line of lines) {
        const n = parseInt(line.trim(), 10);
        if (!Number.isFinite(n)) continue;
        if (total === 0) {
          total = n;
          onPage?.(0, n);
        } else {
          onPage?.(n, total);
        }
      }
    });
    proc.stderr.on("data", (chunk: Buffer) => {
      err += chunk.toString();
    });
    proc.on("error", reject);
    proc.on("close", (code) => {
      if (code === 0) resolve(total);
      else reject(new Error(err.trim().split("\n")[0] || `逐页图片生成失败（exit ${code}）`));
    });
  });
}

type DeriveResult = { pdf: boolean; images: number; error?: string };

/** 进度回调附带的阶段信息：出图阶段可以给「第几页 / 共几页」 */
export type DeriveExtra = { page?: number; total?: number; base?: number };

/**
 * 由当前源文件重建派生文件（pdf 版 + 每页 png），并同步数据库行。
 * 调用方保证组目录与源文件已就位。
 */
export async function deriveGroup(
  category: string,
  group: string,
  sourceHash: string,
  onProgress?: (pct: number, cap: number, label: string, extra?: DeriveExtra) => void,
) {
  const dir = groupDir(category, group);
  const source = await prisma.material.findFirst({
    where: { category, group, kind: "source" },
  });
  if (!source || !source.storedPath) throw new Error("缺少源文件");

  const ext = source.ext;
  const srcAbs = path.join(process.cwd(), source.storedPath);
  const results: DeriveResult = { pdf: false, images: 0 };
  const toRel = (x: string) => path.relative(process.cwd(), x).replace(/\\/g, "/");

  // pdf 行去重：历史 bug 会堆积无路径占位行，只保留一条（优先有文件的），其余占位行删除
  const pdfRows = await prisma.material.findMany({
    where: { category, group, kind: "pdf" },
    orderBy: { id: "asc" },
  });
  const pdfKeeper = pdfRows.find((r) => r.storedPath) ?? pdfRows[0];
  const junkPdfIds = pdfRows
    .filter((r) => r.id !== pdfKeeper?.id && !r.storedPath)
    .map((r) => r.id);
  if (junkPdfIds.length) {
    await prisma.material.deleteMany({ where: { id: { in: junkPdfIds } } });
  }
  const oldPdf = pdfKeeper;

  // 旧派生行分类处理：图片行先删（文件一并删）；pdf 行先留着，转换成功后才替换（失败不丢已有 PDF）
  const oldDerived = await prisma.material.findMany({
    where: { category, group, kind: { not: "source" } },
  });
  for (const row of oldDerived) {
    if (row.kind !== "image") continue;
    if (row.storedPath) await fs.rm(path.join(process.cwd(), row.storedPath), { force: true });
  }
  await prisma.material.deleteMany({
    where: { category, group, kind: "image" },
  });

  let pdfPath = "";
  if (ext === "pdf") {
    pdfPath = srcAbs;
    onProgress?.(10, 94, "正在解析 PDF…");
  } else if (ext === "docx" || ext === "doc") {
    // 已有 PDF 且与当前源一致（未标过期）→ 直接复用它出图，不重复跑一遍 Word
    const reusable =
      oldPdf?.storedPath && !oldPdf.stale && oldPdf.hash === sourceHash
        ? path.join(process.cwd(), oldPdf.storedPath)
        : "";

    if (reusable && (await exists(reusable))) {
      pdfPath = reusable;
    } else {
      await fs.mkdir(dir, { recursive: true });
      // 先转到临时文件，成功才替换正式 pdf（失败保留旧 pdf 并标过期）
      const tmpAbs = path.join(dir, `~${group}.tmp.pdf`);
      await fs.rm(tmpAbs, { force: true }); // 清掉上次中断残留的临时文件
      onProgress?.(6, 60, "正在转换 PDF…");
      try {
        await docxToPdf(srcAbs, tmpAbs);
      } catch (e) {
        await fs.rm(tmpAbs, { force: true });
        results.error = e instanceof Error ? e.message.split("\n")[0] : "转换失败";
        if (oldPdf) {
          await prisma.material.update({ where: { id: oldPdf.id }, data: { stale: true } });
        } else {
          await prisma.material.create({
            data: {
              category,
              group,
              kind: "pdf",
              name: `${group}.pdf`,
              ext: "pdf",
              stale: true,
              hash: sourceHash,
              sortOrder: source.sortOrder,
            },
          });
        }
        return results;
      }
      if (oldPdf?.storedPath && oldPdf.storedPath !== toRel(tmpAbs)) {
        await fs.rm(path.join(process.cwd(), oldPdf.storedPath), { force: true });
      }
      const outAbs = path.join(dir, `${group}.pdf`);
      await fs.rm(outAbs, { force: true });
      try {
        await fs.rename(tmpAbs, outAbs);
      } catch (e) {
        await fs.rm(tmpAbs, { force: true });
        results.error = "PDF 替换失败（文件可能被占用）";
        return results;
      }
      pdfPath = outAbs;
    }
  } else if (["jpg", "jpeg", "png", "webp"].includes(ext)) {
    return results; // 图片源无需派生
  } else {
    results.error = "该文件类型不支持生成（仅支持 PDF/Word 文档）";
    return results;
  }

  if (pdfPath) {
    const stat = await fs.stat(pdfPath);
    if (oldPdf) {
      await prisma.material.update({
        where: { id: oldPdf.id },
        data: { path: toRel(pdfPath), storedPath: toRel(pdfPath), size: stat.size, hash: sourceHash, stale: false },
      });
    } else {
      await prisma.material.create({
        data: {
          category,
          group,
          kind: "pdf",
          name: `${group}.pdf`,
          path: toRel(pdfPath),
          storedPath: toRel(pdfPath),
          ext: "pdf",
          size: stat.size,
          hash: sourceHash,
          sortOrder: source.sortOrder,
        },
      });
    }
    results.pdf = true;

    const basePct = ext === "pdf" ? 10 : 58;
    onProgress?.(basePct, 94, "正在生成逐页图片…", { page: 0, total: 0, base: basePct });
    try {
      const n = await pdfToImages(pdfPath, dir, group, (done, total) => {
        onProgress?.(
          basePct + ((94 - basePct) * done) / Math.max(1, total),
          94,
          "正在生成逐页图片…",
          { page: done, total, base: basePct },
        );
      });
      results.images = n;
      for (let i = 1; i <= n; i++) {
        const name = `${group}_image-${String(i).padStart(2, "0")}.png`;
        const relImg = path.relative(process.cwd(), path.join(dir, name)).replace(/\\/g, "/");
        const st = await fs.stat(path.join(dir, name));
        await prisma.material.create({
          data: {
            category,
            group,
            kind: "image",
            pageNo: i,
            name,
            path: relImg,
            storedPath: relImg,
            ext: "png",
            size: st.size,
            hash: sourceHash,
            sortOrder: source.sortOrder,
          },
        });
      }
    } catch (e) {
      results.error = e instanceof Error ? e.message.split("\n")[0] : "图片生成失败";
    }
  }
  return results;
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
  const rel = path.relative(process.cwd(), abs).replace(/\\/g, "/");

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
  if (source.storedPath) {
    await fs.rm(path.join(process.cwd(), source.storedPath), { force: true });
  }

  const fileName = sourceFileName(group, ext);
  const abs = path.join(dir, fileName);
  const buffer = Buffer.from(await file.arrayBuffer());
  await fs.writeFile(abs, buffer);
  const hash = sha256(buffer);
  const rel = path.relative(process.cwd(), abs).replace(/\\/g, "/");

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
    const rel = row.storedPath
      ? path.relative(process.cwd(), path.join(newDir, name)).replace(/\\/g, "/")
      : "";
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
