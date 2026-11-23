/** 按扩展名决定用哪个前端查看器；所有入口（材料库 / 课程 / 通用预览）共用这一份判断 */
export type PreviewKind =
  | "pdf"
  | "docx"
  | "doc"
  | "pptx"
  | "ppt"
  | "sheet"
  | "text"
  | "image";

export const IMAGE_EXTS = ["png", "jpg", "jpeg", "webp", "gif", "bmp", "svg", "avif"];
export const DOCX_EXTS = ["docx"];
export const DOC_EXTS = ["doc"];
// 现代演示文稿：同一个 ZIP + XML 容器，共用 pptx 引擎
export const PPTX_EXTS = ["pptx", "pptm", "ppsx", "potx", "ppsm", "potm"];
// 97–2003 二进制演示文稿，需要独立的 ppt 引擎
export const PPT_EXTS = ["ppt", "pot", "pps"];
export const SHEET_EXTS = ["xlsx", "xls", "xlsm", "csv", "tsv"];
export const TEXT_EXTS = ["txt", "md", "markdown"];

/** .pps 两种引擎都能读，优先按老二进制处理，避免误送进 PPTX 解析 */
const legacyPpt = new Set(PPT_EXTS);

export function previewKind(ext: string): PreviewKind | null {
  const value = ext.toLowerCase();
  if (value === "pdf") return "pdf";
  if (DOCX_EXTS.includes(value)) return "docx";
  if (DOC_EXTS.includes(value)) return "doc";
  if (legacyPpt.has(value)) return "ppt";
  if (PPTX_EXTS.includes(value)) return "pptx";
  if (SHEET_EXTS.includes(value)) return "sheet";
  if (TEXT_EXTS.includes(value)) return "text";
  if (IMAGE_EXTS.includes(value)) return "image";
  return null;
}