export { cn } from "cn";

/** 文件大小展示：KB/MB 一位小数，与材料库、导师附件一致 */
export function fmtSize(n: number): string {
  return n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`;
}

/** 消息/会话时间（ZCode Hgn 口径）：当天 HH:mm；昨天「昨天 HH:mm」；同年「M月d日 HH:mm」；跨年带年份 */
export function formatChatTime(iso: string, now = Date.now()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const base = new Date(now);
  const time = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  if (sameDay(d, base)) return time;
  const yesterday = new Date(base);
  yesterday.setDate(base.getDate() - 1);
  if (sameDay(d, yesterday)) return `昨天 ${time}`;
  const monthDay = `${d.getMonth() + 1}月${d.getDate()}日 ${time}`;
  return d.getFullYear() === base.getFullYear() ? monthDay : `${d.getFullYear()}年${monthDay}`;
}
