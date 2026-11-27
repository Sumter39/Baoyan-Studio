/** 趋势图画布几何常量：TrendChart 绘制与统计页空态 SVG 共用（纯常量，无 "use client"）。
 *  l = 46：左侧留出 y 轴刻度文案（「286万」量级）的空间。 */
export const TREND_W = 720;
export const TREND_H = 250;
export const TREND_PAD = { l: 46, r: 10, t: 16, b: 26 } as const;
