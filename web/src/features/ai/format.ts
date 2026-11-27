/** AI 统计与图表格式的公共小工具 */

/** 千分位整数（zh-CN） */
export const fmtNumber = (n: number) => n.toLocaleString("zh-CN");

/** 大数压成万/亿；窄卡片、环心、图上刻度共用。digits 控制小数位（默认 1 位，0 = 取整） */
export function fmtCompact(n: number, digits = 1) {
  if (n >= 1e8) return `${(n / 1e8).toFixed(digits).replace(/\.0$/, "")}亿`;
  if (n >= 1e4) return `${(n / 1e4).toFixed(digits).replace(/\.0$/, "")}万`;
  return fmtNumber(n);
}

/** 两位补零（月 / 日 / 时 / 分） */
export const pad2 = (x: number) => String(x).padStart(2, "0");

/** 一天的毫秒数 */
export const DAY_MS = 86_400_000;
