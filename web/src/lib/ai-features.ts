/** AI 功能常量：前后端共用（本文件不得 import 服务端模块） */

export type AiFeature = "advisor-analyze" | "test" | "statement-doc";

/** 功能中文名（功能分配 / 消耗明细页展示用） */
export const AI_FEATURE_LABELS: Record<string, string> = {
  "advisor-analyze": "导师来信分析",
  "statement-doc": "AI 文书",
  test: "连通测试",
};

/** 功能配色（统计图表用，与院校总览点缀色同体系） */
export const AI_FEATURE_COLORS: Record<string, string> = {
  "advisor-analyze": "#10b981",
  "statement-doc": "#8b5cf6",
  test: "#f59e0b",
};
export const aiFeatureColor = (f: string) => AI_FEATURE_COLORS[f] ?? "#a1a1aa";
