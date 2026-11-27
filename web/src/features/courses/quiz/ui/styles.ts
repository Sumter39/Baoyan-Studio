/** 题集演示共用的小控件样式（与 7.2 视觉规则一致：30px 控件、细边、单主按钮）。 */

export const DEMO_BTN =
  "inline-flex h-[30px] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border-[0.5px] border-neutral-200 bg-white px-2.5 text-[11.5px] text-neutral-600 transition-[background-color,border-color,box-shadow,transform,scale] duration-150 hover:border-neutral-300 hover:bg-neutral-50 hover:shadow-[0_1px_2px_rgba(0,0,0,0.04)] active:scale-[0.98]";

/** 主操作（提交 / 导入 / 再练）：沙色实填，和章节行「续答」同款，不用深色实心。 */
export const DEMO_BTN_SAND =
  "inline-flex h-[30px] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border-[0.5px] border-[#e5d7bf] bg-[#f6f1e7] px-3 text-[11.5px] font-medium text-[#4a3d2b] shadow-[inset_0_1px_0_rgba(255,255,255,0.65)] transition-[background-color,border-color,transform,scale] duration-150 hover:border-[#d8c5a4] hover:bg-[#f0e8d5] active:scale-[0.98] disabled:pointer-events-none disabled:opacity-40";

export const DEMO_BTN_GHOST =
  "inline-flex h-[26px] items-center justify-center gap-1 whitespace-nowrap rounded-md px-2 text-[11px] text-neutral-500 transition-[background-color,color,transform,scale] hover:bg-neutral-100 hover:text-neutral-900 active:scale-[0.98]";

export const DEMO_ICON_BTN =
  "flex h-7 w-7 items-center justify-center rounded-md text-neutral-500 transition-[background-color,color,transform,scale] duration-150 hover:bg-neutral-100 hover:text-neutral-900 active:scale-90";

/** 次级动作：白底发丝边，和沙色主操作区分。 */
export const BTN_GHOST =
  "inline-flex h-9 items-center gap-1.5 rounded-lg border-[0.5px] border-neutral-200 bg-white px-3 text-[12px] text-neutral-600 transition-colors duration-300 hover:border-neutral-300 hover:bg-neutral-50 hover:text-neutral-900";

export const DEMO_CHIP = "inline-flex h-5 items-center rounded px-1.5 text-[9.5px] leading-none";

/** 概览卡上的全局动作：白纸底 + 沙色细边，裸图标 + 内联计数，不做嵌套图标底。 */
export const BTN_PAPER =
  "group inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-[10px] border border-[#e0d1b6] bg-white px-3.5 text-[12.5px] font-medium tracking-[0.01em] text-[#3e331f] shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_1px_2px_rgba(90,70,40,0.05),0_10px_24px_-18px_rgba(90,70,40,0.45)] transition-[background-color,border-color,transform,scale,box-shadow] duration-300 hover:border-[#d2bc98] hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_2px_4px_rgba(90,70,40,0.06),0_12px_26px_-18px_rgba(90,70,40,0.5)] active:scale-[0.985] disabled:pointer-events-none disabled:opacity-40";
export const PAPER_COUNT = "quiz-serif tabular-nums text-[13px] leading-none text-[#8a6a3c]";
export const PAPER_ICON_SHUFFLE =
  "shrink-0 text-[#b08850] group-hover:animate-[quiz-shuffle_560ms_cubic-bezier(0.36,0.07,0.19,0.97)] group-focus-visible:animate-[quiz-shuffle_560ms_cubic-bezier(0.36,0.07,0.19,0.97)]";
export const PAPER_ICON_REWIND =
  "shrink-0 text-[#b08850] group-hover:animate-[quiz-rewind_620ms_cubic-bezier(0.4,0,0.2,1)] group-focus-visible:animate-[quiz-rewind_620ms_cubic-bezier(0.4,0,0.2,1)]";
export const PAPER_ICON_TRASH =
  "shrink-0 text-[#b08850] group-hover:animate-[quiz-trash_520ms_cubic-bezier(0.36,0.07,0.19,0.97)] group-focus-visible:animate-[quiz-trash_520ms_cubic-bezier(0.36,0.07,0.19,0.97)]";

/** 章节行 / 抽屉 / 答题页的主操作：沙色实填，比白纸钮更实。 */
export const BTN_SAND_FILLED =
  "inline-flex h-9 items-center gap-2 rounded-lg border-[0.5px] border-[#e5d7bf] bg-[#f6f1e7] px-3.5 text-[12px] font-medium text-[#4a3d2b] shadow-[inset_0_1px_0_rgba(255,255,255,0.65)] transition-[background-color,border-color,transform,scale] duration-300 hover:border-[#d8c5a4] hover:bg-[#f0e8d5] active:scale-[0.98] disabled:pointer-events-none disabled:opacity-40";

/** 掌握度四态：点 / 环 / 图例共用一套颜色。 */
export const Q_STATUS = {
  mastered: { label: "已掌握", dot: "bg-emerald-500", text: "text-emerald-700", chart: "#10b981" },
  doing: { label: "练习中", dot: "bg-[#d9b06a]", text: "text-[#8a6a3f]", chart: "#d9b06a" },
  todo: { label: "未掌握", dot: "bg-red-400", text: "text-red-600", chart: "#e0685c" },
  untouched: { label: "未作答", dot: "bg-neutral-400", text: "text-neutral-500", chart: "#a8a29e" },
} as const;

export type QStatus = keyof typeof Q_STATUS;
export const STATUS_ORDER: QStatus[] = ["mastered", "doing", "todo", "untouched"];