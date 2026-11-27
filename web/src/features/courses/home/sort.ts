import type { CourseSummary, CourseSortDirection, CourseSortField, CourseHomeOverlay } from "./types";

/** 置顶优先，再按字段排序；主区与侧栏共用同一份排序结果 */
export function sortCourses(courses: CourseSummary[], sortBy: CourseSortField, direction: CourseSortDirection) {
  return courses.slice().sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    const delta = sortBy === "name"
      ? a.name.localeCompare(b.name, "zh-CN", { numeric: true, sensitivity: "base" })
      : new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime();
    return direction === "asc" ? delta : -delta;
  });
}

export function activeCourses(courses: CourseSummary[]) {
  return courses.filter((course) => !course.archived);
}

export function archivedCourses(courses: CourseSummary[]) {
  return courses.filter((course) => course.archived);
}

export function searchCourses(courses: CourseSummary[], query: string) {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return courses;
  return courses.filter((course) => course.name.toLocaleLowerCase().includes(needle));
}

/** 把未落库的乐观操作覆盖层套到服务端快照上（主区与侧栏共用同一推导） */
export function applyOverlay(courses: CourseSummary[], overlay: CourseHomeOverlay): CourseSummary[] {
  const deleted = new Set(overlay.deleted);
  return courses
    .filter((course) => !deleted.has(course.id))
    .map((course) => {
      const name = overlay.names[course.id];
      const pinned = overlay.pinned[course.id];
      const archived = overlay.archived[course.id];
      if (name === undefined && pinned === undefined && archived === undefined) return course;
      return {
        ...course,
        ...(name !== undefined ? { name } : {}),
        ...(pinned !== undefined ? { pinned } : {}),
        ...(archived !== undefined ? { archived } : {}),
      };
    });
}
