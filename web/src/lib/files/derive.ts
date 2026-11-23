import "server-only";

import { execFile, spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { readEnv } from "@/lib/env-file";
import { exists, groupDir } from "@/lib/files";
import { prisma } from "@/lib/prisma";
import { resolveStored, toStoredPath } from "@/lib/files/stored-path";

const execFileAsync = promisify(execFile);

/** 带 PyMuPDF 的 python 解释器：与 DATA_DIR 同一份根 .env 配置，缺配置显式报错，不兜底机器路径 */
function pyInterpreter(): string {
  const py = readEnv("PYMUPDF_PYTHON").value;
  if (!py) {
    throw new Error("未配置 PYMUPDF_PYTHON（在 .env 里写带 PyMuPDF 的 python.exe 路径），无法生成 PDF 逐页图片");
  }
  return py;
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

  const py = pyInterpreter();
  return new Promise<number>((resolve, reject) => {
    const proc = spawn(py, ["-u", "-c", code, pdfAbs, dir, group]);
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
  const srcAbs = resolveStored(source.storedPath);
  if (!srcAbs) throw new Error("源文件路径非法");
  const results: DeriveResult = { pdf: false, images: 0 };
  const toRel = toStoredPath;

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
    const stale = resolveStored(row.storedPath);
    if (stale) await fs.rm(stale, { force: true });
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
        ? (resolveStored(oldPdf.storedPath) ?? "")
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
      const oldPdfAbs = resolveStored(oldPdf?.storedPath);
      if (oldPdfAbs && oldPdfAbs !== path.resolve(tmpAbs)) {
        await fs.rm(oldPdfAbs, { force: true });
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
        const relImg = toStoredPath(path.join(dir, name));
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
