import { CalendarDays, Flag, MoreHorizontal, Sun, Zap, type LucideIcon } from "lucide-react";

/** 批次 → 顶栏图标 */
export const CHANNEL_ICON: Record<string, LucideIcon> = {
  夏令营: Sun,
  预推免: Zap,
  九推: Flag,
  其它: MoreHorizontal,
};

export const CALENDAR_ICON = CalendarDays;
