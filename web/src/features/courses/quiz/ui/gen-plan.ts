/** 手动出题参数：只读所选章节的正文，不把整篇 MD 交给模型。 */

export const GEN_TYPES = [
  { key: "single", label: "单选" },
  { key: "multiple", label: "多选" },
  { key: "judge", label: "判断" },
] as const;

export type GenType = (typeof GEN_TYPES)[number]["key"];

export const DIFFICULTY_LABEL: Record<1 | 2 | 3, string> = { 1: "基础", 2: "进阶", 3: "挑战" };

/** 题量三档预设；自定义走输入框，超过上限按上限收。 */
export const GEN_COUNT_PRESETS = [3, 5, 10] as const;
export const GEN_COUNT_MAX = 10;

export type QuizGenPlan = {
  count: number;
  types: GenType[];
  difficulty: 1 | 2 | 3;
};

/** 工作台提交的完整请求：带上是哪一章。 */
export type QuizGenRequest = QuizGenPlan & {
  chapterId: number;
  chapterTitle: string;
};

/** 每步停留时长：真实步骤耗时不等，走同一个节拍反而显得假。 */
export const GEN_STEP_DELAY = [420, 620, 560, 480, 560];
/** 最后一步完成后到出结果的停顿。 */
export const GEN_TAIL_DELAY = 520;

export type GenStep = { label: string; detail: string };

/** 出题执行记录：工作台的内联进度用这套文案；重复数要等接口返回，步骤里不写死。 */
export function genSteps(request: QuizGenRequest): GenStep[] {
  return [
    { label: "读取章节正文", detail: request.chapterTitle },
    { label: "调用 course-quiz 模型", detail: `生成 ${request.count} 题` },
    { label: "校验答案与来源引用", detail: "逐题核对" },
    { label: "fingerprint 去重", detail: "跳过重复题" },
    { label: "写入题目池", detail: "更新题库" },
  ];
}
