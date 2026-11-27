/** 课程主页界面偏好：AppSetting 里的 key 与解析规则（服务端 SSR 初值 / 客户端写入共用） */
import type { CourseHomePrefs } from "./types";

export const COURSE_HOME_PREFS_KEY = "course-home-ui-v1";

export const COURSE_HOME_PREFS_DEFAULT: CourseHomePrefs = {
  sortBy: "updatedAt",
  direction: "desc",
  view: "list",
  pageSize: 6,
};

/** 逐字段校验合并，缺字段/非法值回落默认；unknown 输入安全 */
export function parseCourseHomePrefs(raw: string | null | undefined): CourseHomePrefs {
  if (!raw) return { ...COURSE_HOME_PREFS_DEFAULT };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return { ...COURSE_HOME_PREFS_DEFAULT };
    const row = parsed as Record<string, unknown>;
    const prefs: CourseHomePrefs = { ...COURSE_HOME_PREFS_DEFAULT };
    if (row.sortBy === "updatedAt" || row.sortBy === "name") prefs.sortBy = row.sortBy;
    if (row.direction === "asc" || row.direction === "desc") prefs.direction = row.direction;
    if (row.view === "grid" || row.view === "list") prefs.view = row.view;
    if (row.pageSize === 6 || row.pageSize === 9 || row.pageSize === 12) prefs.pageSize = row.pageSize;
    return prefs;
  } catch {
    return { ...COURSE_HOME_PREFS_DEFAULT };
  }
}
