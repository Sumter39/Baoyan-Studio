# Word 预览兼容

DOC 与 DOCX 不是同一条预览路径。先区分三种场景：

| 场景 | 实际路径 |
|---|---|
| 材料库源文件行预览 DOC | 有可用组内 PDF 时打开 `PdfView`，标注「以组内 PDF 版预览」；否则走 DOC 引擎 |
| 材料库源文件行预览 DOCX | 始终直接走 `DocxPreview`，即使组内已有 PDF 也不改道 |
| 直接预览原始 DOCX | `DocxPreview` + `@file-viewer/docx`，浏览器解析，无服务端转换 |
| 直接预览原始 DOC | `DocPreview` + `@file-viewer/doc`，浏览器解析二进制，无服务端转换 |
| 生成组内 PDF | 服务端 Word COM，DOC / DOCX 共用，见[派生管线](./派生管线.md) |

因此「材料库 Word 预览」要分格式核对：DOC 可优先使用 Word 导出的 PDF，DOCX 始终使用浏览器 DOCX 引擎；两者在无可用 PDF 或需要直接预览原始文件时分别走对应引擎。

## DOCX 兼容处理

`docx-preview.tsx` 用 `cache: "no-store"` 拉取原始字节，调用 `renderAsync` 时启用实验特性、严格 Word 兼容与 `awaitLayout`，尽量等排版稳定后展示。当前额外处理有：

- 清掉引擎写入的 Word 对象名 `title`，避免悬停出现「文本框 77」等系统提示。
- 浮动文本框未显式声明内边距时补 Word 默认值；引擎把省略值当 0，会与显式声明的框错位。
- 禁止 `.docx-shape-textbox` 子元素 flex 收缩，保持 Word 内容原样溢出，避免多列简历整列压缩。
- 对「色块 + 浅色短文本」做实测矩形对齐；每轮按现有位移加残差重算，收敛后清除 transform。
- `MutationObserver` 跟随异步排版重算，低频 tick 兜住 CSS zoom 后重对齐；判断时排除文本框自身外框，避免误认色块。
- `preview.css` 覆盖引擎默认灰底、内边距和重阴影，统一文档页间距。

正文行网格的上游补丁在 `patch-docx-engine.mjs`；文本框段落规则不要跟着改，见[预览引擎与构建资产](./预览引擎与构建资产.md)。

## DOC 兼容处理

`doc-preview.tsx` 用 `createMsDocViewer(...).load(buffer)` 直接解析 Word 97–2003，输出 HTML / CSS，不生成中间文件，也不套用 DOCX 的 OpenXML 补丁。外层 `.msdoc-root` 只统一最大页宽、居中与阴影。

浏览器引擎用于快速查看；涉及精确版面、字体替换或复杂浮动对象时，以组内 Word COM 生成的 PDF 作为最终核对口径。解析失败一律提示下载，不静默切换格式。
