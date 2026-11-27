/** 课程主页（/learn）与侧栏课程列表共享的类型。 */

export type CourseSortField = "updatedAt" | "name";
export type CourseSortDirection = "asc" | "desc";
export type CourseViewMode = "grid" | "list";

/** 课程摘要：SSR 查询序列化后传给客户端；pinned/archived 未同步前允许缺省 */
export type CourseSummary = {
  id: number;
  name: string;
  updatedAt: string;
  pinned?: boolean;
  archived?: boolean;
  chapters?: number;
  courseware?: number;
};

/** 跨刷新保存的主页界面偏好（AppSetting key：course-home-ui-v1） */
export type CourseHomePrefs = {
  sortBy: CourseSortField;
  direction: CourseSortDirection;
  view: CourseViewMode;
  pageSize: number;
};

/** 未落库前的乐观操作覆盖层：重命名 / 置顶 / 存档 / 删除的本地先行状态 */
export type CourseHomeOverlay = {
  names: Record<number, string>;
  pinned: Record<number, boolean>;
  archived: Record<number, boolean>;
  deleted: number[];
};

export const EMPTY_OVERLAY: CourseHomeOverlay = { names: {}, pinned: {}, archived: {}, deleted: [] };

export type CourseHomeOp =
  | { type: "rename"; id: number; name: string }
  | { type: "pin"; id: number; pinned: boolean }
  | { type: "archive"; id: number; archived: boolean }
  | { type: "delete"; id: number };
