/**
 * Chromium 程序化滚动进度曲线（时间比例 → 路程比例）。
 * 源码 cc/base/features.cc：PROGRAMMATIC_SCROLL_ANIMATION_CURVE(0.4, 0.0, 0.0, 1.0, 1500)
 * 即 cubic-bezier(0.4, 0, 0, 1) 的采样表——前 27.5% 时间走完一半路程，长尾爬行收尾。
 * 切换时刻用它的反函数排布才与滚动同节奏。
 */
const SCROLL_CURVE: [number, number][] = [
  [0, 0],
  [0.098, 0.028],
  [0.162, 0.104],
  [0.203, 0.216],
  [0.237, 0.352],
  [0.275, 0.5],
  [0.331, 0.648],
  [0.419, 0.784],
  [0.55, 0.896],
  [0.74, 0.972],
  [0.86, 0.993],
  [1, 1],
];

/** 路程比例 f → 时间比例（对实测曲线做分段线性反插值） */
export function scrollCurveTime(f: number): number {
  for (let i = 1; i < SCROLL_CURVE.length; i++) {
    const [t1, p1] = SCROLL_CURVE[i - 1];
    const [t2, p2] = SCROLL_CURVE[i];
    if (f <= p2) {
      const r = p2 === p1 ? 0 : (f - p1) / (p2 - p1);
      return t1 + r * (t2 - t1);
    }
  }
  return 1;
}

/**
 * 时长模型：源码结构为 min(√距离, 上限) ÷ 60 秒（scroll_offset_animation_curve.cc kDeltaBased 分支）；
 * 常数按本机实测校准（308/1048/1900px → 351/660/656ms）：除数取 50、上限 650ms，三点误差 ≤13ms。
 */
export function smoothScrollDuration(distance: number): number {
  return Math.min(650, 50 * Math.sqrt(distance));
}
