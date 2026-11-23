// 给 pdfjs-dist 打注释编辑器拖拽守卫补丁，npm install 后由 postinstall 自动执行（幂等）。
// PDFViewer 装配文档时就会在 document 上挂 dragover / drop 监听，而处理函数遍历的
// #editorTypes 只有进注释编辑模式才赋值；本项目预览从不开编辑模式，字段恒为 null，
// 页面上任何原生拖拽（拖选正文、拖图）都会触发 TypeError。补丁 = 两个处理函数开头加空值守卫。
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const file = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "node_modules/pdfjs-dist/build/pdf.mjs",
);

// probe 命中说明已打过补丁，跳过；pattern 与 probe 都不中说明 pdfjs 升级了，报错终止 install。
const edits = [
  {
    name: "dragOver 空值守卫",
    probe: /dragOver\(event\) \{\s*if \(!this\.#editorTypes\) \{/,
    pattern: /dragOver\(event\) \{\n    for \(/,
    replace: "dragOver(event) {\n    if (!this.#editorTypes) {\n      return;\n    }\n    for (",
  },
  {
    name: "drop 空值守卫",
    probe: /drop\(event\) \{\s*if \(!this\.#editorTypes\) \{/,
    pattern: /drop\(event\) \{\n    for \(const item of/,
    replace: "drop(event) {\n    if (!this.#editorTypes) {\n      return;\n    }\n    for (const item of",
  },
];

let source = await readFile(file, "utf8");
let applied = 0;
for (const edit of edits) {
  if (edit.probe.test(source)) continue;
  if (!edit.pattern.test(source)) {
    throw new Error(`pdfjs 拖拽守卫补丁点失配（pdfjs-dist 升级了？需要重对位置）: ${edit.name}`);
  }
  source = source.replace(edit.pattern, edit.replace);
  applied += 1;
}
if (applied) await writeFile(file, source);
console.log(`pdfjs editor patch: ${applied} applied, ${edits.length - applied} already patched`);
