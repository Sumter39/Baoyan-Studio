/** AI 统计与图表格式的公共小工具 */

/** 千分位整数（zh-CN） */
export const fmtNumber = (n: number) => n.toLocaleString("zh-CN");

/** 两位补零（月 / 日 / 时 / 分） */
export const pad2 = (x: number) => String(x).padStart(2, "0");

/** 一天的毫秒数 */
export const DAY_MS = 86_400_000;
