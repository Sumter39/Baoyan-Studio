/** AI 功能常量：前后端共用（本文件不得 import 服务端模块） */

/** 可指派的功能（消耗记录枚举）。test 不在内：连通测试不计消耗，
 *  早期遗留的 test 消耗行靠 LABELS/COLORS 的 test 条目兜住展示 */
export type AiFeature = "advisor-analyze" | "writer-doc" | "course-chat" | "vision-transcribe";

/** 功能中文名（功能分配 / 消耗明细页展示用） */
export const AI_FEATURE_LABELS: Record<string, string> = {
  "advisor-analyze": "导师来信分析",
  "writer-doc": "AI 文书",
  "course-chat": "课程问答",
  "vision-transcribe": "视觉转写",
  test: "连通测试",
};

/** 功能配色（统计图表用，与院校总览点缀色同体系） */
export const AI_FEATURE_COLORS: Record<string, string> = {
  "advisor-analyze": "#10b981",
  "writer-doc": "#8b5cf6",
  "course-chat": "#3b82f6",
  "vision-transcribe": "#f97316",
  test: "#f59e0b",
};
export const aiFeatureColor = (f: string) => AI_FEATURE_COLORS[f] ?? "#a1a1aa";
