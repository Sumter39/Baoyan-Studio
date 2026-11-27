import "server-only";

/** 来源映射（LearnFile.meta）：chapters 保序；sections 空 = 整章归属（结构化文档并入），
 *  非空 = MD 里实际写下的 ### 标题清单（删除定位键）；figures = 该课件落库的插图名 */
export type CourseFileMapping = { chapters: { title: string; sections: string[] }[]; figures: string[] };

/** 读回课件行上的来源映射；形状不符或没有章节条目返回 null（老课件只有普通删除） */
export function parseCourseFileMapping(meta: unknown): CourseFileMapping | null {
  if (!meta || typeof meta !== "object") return null;
  const raw = meta as { chapters?: unknown; figures?: unknown };
  if (!Array.isArray(raw.chapters)) return null;
  const chapters: CourseFileMapping["chapters"] = [];
  for (const c of raw.chapters) {
    if (!c || typeof c !== "object") continue;
    const title = (c as { title?: unknown }).title;
    if (typeof title !== "string" || !title.trim()) continue;
    const sectionsRaw = (c as { sections?: unknown }).sections;
    const names = Array.isArray(sectionsRaw)
      ? sectionsRaw.filter((s): s is string => typeof s === "string" && s.trim().length > 0)
      : [];
    chapters.push({ title, sections: names });
  }
  if (!chapters.length) return null;
  const figures = Array.isArray(raw.figures) ? raw.figures.filter((f): f is string => typeof f === "string") : [];
  return { chapters, figures };
}
