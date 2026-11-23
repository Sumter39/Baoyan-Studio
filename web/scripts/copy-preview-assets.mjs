// 把预览引擎的 worker / 字体资产从 node_modules 复制到 public，Next 构建后仍可直接访问。
import { cp, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const modules = path.join(root, "node_modules");
const pub = path.join(root, "public");

const copies = [
  ["pdfjs-dist/build/pdf.worker.min.mjs", "preview/pdf.worker.mjs"],
  ["pdfjs-dist/cmaps", "pdfjs/cmaps"],
  ["pdfjs-dist/standard_fonts", "pdfjs/standard_fonts"],
  ["pdfjs-dist/wasm", "pdfjs/wasm"],
  ["@file-viewer/pptx/dist/worker/pptx.worker.js", "preview/pptx.worker.js"],
  ["@file-viewer/ppt/dist/pptjs.worker.js", "preview/ppt.worker.js"],
];

for (const [from, to] of copies) {
  const src = path.join(modules, from);
  const dest = path.join(pub, to);
  await mkdir(path.dirname(dest), { recursive: true });
  await cp(src, dest, { recursive: true });
  console.log(`copied ${from} -> public/${to}`);
}