export { cn } from "cn";

/** 文件大小展示：KB/MB 一位小数，与材料库、导师附件一致 */
export function fmtSize(n: number): string {
  return n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`;
}
