"use client";

import { BotAvatar } from "bot-avatars";

/** 面板头徽标：bot-avatars（MIT, Jakub Antalik）的 Ghost，毛绒白团，眨眼/张望/偶尔跳一下，近处光标会跟着看 */
export function GhostAvatar({ size = 28 }: { size?: number }) {
  // 表头只有 36px 高，默认 26 的跳跃高度会顶到上边框；压到 4，留住“跳一下”但不越界
  return <BotAvatar type="ghost" size={size} jumpHeight={4} aria-label="章节助手" />;
}
