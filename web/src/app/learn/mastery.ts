/** 掌握判定与复习排期的演示口径；接库后由 FSRS-6 调度与答题记录驱动 */

import type { DemoCourse, DemoPoint, DemoQuestion } from "./demo-data";

/** 评分 → 下次复习的演示排期：忘记明天重来，模糊固定 3 天，记得按连击阶梯拉长 */
export function nextDueLabel(rating: "remember" | "fuzzy" | "forget", rememberStreak: number): string {
  if (rating === "forget") return "明天";
  if (rating === "fuzzy") return "3 天后";
  const ladder = ["明天", "3 天后", "7 天后", "15 天后"];
  return ladder[Math.min(rememberStreak, ladder.length - 1)];
}

/** 自测队列的弱点加权排序：错题最先，其后按知识点掌握程度 learning → new → mastered */
export function weightedQuizOrder(course: DemoCourse): DemoQuestion[] {
  const wrongIds = new Set(
    course.attempts.filter((a) => !a.correct).map((a) => a.questionId),
  );
  const weight = (q: DemoQuestion) => {
    if (wrongIds.has(q.id)) return 0;
    const point = findPointById(course, q.pointId);
    if (point?.mastery === "learning") return 1;
    if (!point || point.mastery === "new") return 2;
    return 3;
  };
  return [...course.questions].sort((a, b) => weight(a) - weight(b));
}

function findPointById(course: DemoCourse, id: string): DemoPoint | undefined {
  for (const chapter of course.chapters) {
    for (const section of chapter.sections) {
      const point = section.points.find((p) => p.id === id);
      if (point) return point;
    }
  }
  return undefined;
}

/** 填空题的宽松判定：去空格转小写后包含任一关键词即算对 */
export function fillMatch(input: string, keywords: string[]): boolean {
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, "");
  const text = norm(input);
  return keywords.some((k) => text.includes(norm(k)));
}

/** 多选题判定：选中集合与答案集合一致 */
export function multiMatch(picked: number[], answer: number[]): boolean {
  const a = [...picked].sort().join(",");
  const b = [...answer].sort().join(",");
  return a === b;
}

export function optionLetters(indices: number[]): string {
  return indices.map((i) => String.fromCharCode(65 + i)).join("、");
}
