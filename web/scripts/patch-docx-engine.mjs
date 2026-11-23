// 给 @file-viewer/docx 引擎打 Word 排版规则补丁，npm install 后由 postinstall 自动执行（幂等）。
// 同时处理 dist/docx-preview.js（CJS）与 dist/docx-preview.mjs（ESM，Turbopack 走这份），两者仅缩进不同。
// 正文行网格改为 Word 的「向上凑整格」：行高 = ceil(倍数×自然行高 / 行距格) × 格；
// 引擎原用 max(倍数×格, ceil(自然行高/格)×格)，倍数 ≥ 2 时比 Word 少算一格。
// 注：文本框段落不动——引擎对 compatLnSpc 文本框做网格对齐、对 exact 行距跳过，
// 与 Word 实测行为一致（2026-11-20 用 Word COM + PDF 逐像素核对过），不要"修"它。
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const distDir = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "node_modules/@file-viewer/docx/dist",
);
const files = ["docx-preview.js", "docx-preview.mjs"];

// probe 命中说明已打过补丁，跳过；pattern 与 probe 都不中说明引擎变了，报错终止 install。
const edits = [
  {
    name: "正文行网格改为 Word 的向上凑整格（gridFontLineHeight）",
    probe: /natural \* multiplier - 1 \/ 64/,
    pattern:
      /return Math\.max\(pitch \* multiplier, Math\.max\(1, Math\.ceil\(\(natural - 1 \/ 64\) \/ pitch\)\) \* pitch\);/,
    replace: () => `return Math.max(1, Math.ceil((natural * multiplier - 1 / 64) / pitch)) * pitch;`,
  },
];

let appliedTotal = 0;
for (const name of files) {
  const file = path.join(distDir, name);
  let source = await readFile(file, "utf8");
  let applied = 0;
  for (const edit of edits) {
    if (edit.probe.test(source)) continue;
    if (!edit.pattern.test(source)) {
      throw new Error(`docx 引擎补丁点失配（引擎升级了？需要重对位置）: ${name} :: ${edit.name}`);
    }
    source = source.replace(edit.pattern, edit.replace);
    applied += 1;
  }
  if (applied) await writeFile(file, source);
  console.log(`docx engine patch [${name}]: ${applied} applied, ${edits.length - applied} already patched`);
  appliedTotal += applied;
}
