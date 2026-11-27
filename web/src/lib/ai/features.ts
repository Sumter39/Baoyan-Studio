/** AI 功能常量：前后端共用（本文件不得 import 服务端模块） */

/** 可指派的功能（消耗记录枚举）。test 不在内：连通测试不计消耗，
 *  早期遗留的 test 消耗行靠 LABELS/COLORS 的 test 条目兜住展示 */
export const AI_FEATURE_KEYS = [
  "advisor-analyze",
  "writer-doc",
  "course-chat",
  "course-review",
  "course-quiz",
  "vision-transcribe",
] as const;
export type AiFeature = (typeof AI_FEATURE_KEYS)[number];

/** 功能中文名（功能分配 / 消耗明细页展示用） */
export const AI_FEATURE_LABELS: Record<string, string> & Record<AiFeature | "test", string> = {
  "advisor-analyze": "导师来信分析",
  "writer-doc": "AI 文书",
  "course-chat": "课程助教",
  "course-review": "课件生成",
  "course-quiz": "习题生成",
  "vision-transcribe": "视觉转写",
  test: "连通测试",
};

/** 功能配色（统计图表用，与院校总览点缀色同体系） */
export const AI_FEATURE_COLORS: Record<string, string> = {
  "advisor-analyze": "#10b981",
  "writer-doc": "#8b5cf6",
  "course-chat": "#3b82f6",
  "course-review": "#ec4899",
  "course-quiz": "#14b8a6",
  "vision-transcribe": "#f97316",
  test: "#f59e0b",
};
export const aiFeatureColor = (f: string) => AI_FEATURE_COLORS[f] ?? "#a1a1aa";

/** AI 功能的大类分组：模型指派与模型管理共用，避免两边粒度漂移。 */
export const AI_FEATURE_GROUPS: { name: string; features: AiFeature[] }[] = [
  { name: "导师", features: ["advisor-analyze"] },
  { name: "AI 文书", features: ["writer-doc"] },
  {
    name: "课程学习",
    features: ["course-chat", "course-review", "course-quiz"],
  },
  { name: "通用功能", features: ["vision-transcribe"] },
];

const groupedFeatures = AI_FEATURE_GROUPS.flatMap((group) => group.features);
const missingFromGroups = AI_FEATURE_KEYS.filter((feature) => !groupedFeatures.includes(feature));
const duplicatedInGroups = groupedFeatures.filter((feature, index) => groupedFeatures.indexOf(feature) !== index);
if (missingFromGroups.length || duplicatedInGroups.length) {
  throw new Error(
    `AI 功能注册表不一致：${[
      ...missingFromGroups.map((feature) => `${feature} 未分组`),
      ...duplicatedInGroups.map((feature) => `${feature} 重复分组`),
    ].join("；")}`,
  );
}
