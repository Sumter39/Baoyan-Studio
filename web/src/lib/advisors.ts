/** 套磁导师的常量、分组与色板（服务端 / 客户端共用） */

import { STAGE_BAR, STAGE_TONE } from "@/lib/targets";

/**
 * 老师对我的意向：待确认 = 回过信但意向不明，已接受 / 已婉拒 = 明确表态的终态分支。
 * 只保留「发信之后」能观察到的节点，避免和招生情况（名额）混在一起。
 */
export const ADVISOR_STAGES = [
  { key: "待联系", tone: "neutral", hint: "还没发信" },
  { key: "已发信", tone: "blue", hint: "等回复" },
  { key: "待确认", tone: "violet", hint: "老师回过信，意向还不明确" },
  { key: "已接受", tone: "emerald", hint: "老师明确愿意接收" },
  { key: "已婉拒", tone: "red", hint: "老师明确不愿意" },
] as const;
export type AdvisorStage = (typeof ADVISOR_STAGES)[number]["key"];

export const ADVISOR_TITLES = ["教授", "副教授", "研究员", "助理教授", "讲师", "其他"] as const;

/** 招生情况与进度分开：名额是对方的客观状态，进度是我的动作 */
export const RECRUITING = [
  { key: "明确招生", tone: "emerald" },
  { key: "名额未知", tone: "neutral" },
  { key: "名额已满", tone: "amber" },
  { key: "不招生", tone: "red" },
] as const;
export type Recruiting = (typeof RECRUITING)[number]["key"];

export const stageTone = (stage: string) =>
  ADVISOR_STAGES.find((s) => s.key === stage)?.tone ?? "neutral";

/** 进度 pill 与左色条，复用院校那套 STAGE_TONE / STAGE_BAR */
export const stagePillClass = (stage: string) => STAGE_TONE[stageTone(stage)];
export const stageBarClass = (stage: string) => STAGE_BAR[stageTone(stage)];

export const recruitingTone = (r: string) =>
  RECRUITING.find((x) => x.key === r)?.tone ?? "neutral";

/** 一所学校/学院的整体进度：拿到已接受就是赢，其次是待确认、已发信，全拒才红 */
export function advisorTone(rows: { stage: string }[]) {
  if (rows.some((r) => r.stage === "已接受")) return "emerald";
  if (rows.some((r) => r.stage === "待确认")) return "violet";
  if (rows.some((r) => r.stage === "已发信")) return "blue";
  if (rows.length > 0 && rows.every((r) => r.stage === "已婉拒")) return "red";
  return "neutral";
}

export type AdvisorRow = {
  id: number;
  school: string;
  college: string;
  name: string;
  title: string;
  field: string;
  email: string;
  homepage: string;
  recruiting: string;
  stage: string;
  rating: number;
  firstAt: string;
  lastAt: string;
  note: string;
  updatedAt: string;
  /** 未分析来信数（aiAnalyzedAt 为空的来信条数），行内点旗帜可整组标记为已人工分析 */
  unanalyzed: number;
  /** 已分析来信数（aiAnalyzedAt 非空的来信条数），旗帜可恢复为未分析 */
  analyzed: number;
};

export type CollegeGroup = { name: string; advisors: AdvisorRow[] };
export type SchoolGroup = {
  name: string;
  count: number;
  colleges: CollegeGroup[];
  tone: string;
  /** 该校最近一次联系/更新的日期，空串表示还没联系过 */
  last: string;
};

export const schoolLabel = (s: string) => s.trim() || "未填学校";
export const collegeLabel = (c: string) => c.trim() || "未分学院";

/** 学院内排序：意向星高的在前，其次最近联系，最后按名字 */
function byPriority(a: AdvisorRow, b: AdvisorRow) {
  return b.rating - a.rating || b.lastAt.localeCompare(a.lastAt) || a.name.localeCompare(b.name);
}

/** 学校固定展示顺序：清华 → 浙大 → 复旦 在前（兼容全称/简称），其余学校按原序跟在后面 */
const SCHOOL_ORDER = ["清华", "浙", "复旦"];
export const schoolRank = (name: string) => {
  const i = SCHOOL_ORDER.findIndex((k) => name.includes(k));
  return i === -1 ? SCHOOL_ORDER.length : i;
};

/** 学校 → 学院 → 导师三级聚合；同名次内保持入参顺序（最近动过的在上） */
export function groupAdvisors(rows: AdvisorRow[]): SchoolGroup[] {
  const tree = new Map<string, Map<string, AdvisorRow[]>>();
  for (const a of rows) {
    const school = schoolLabel(a.school);
    const college = collegeLabel(a.college);
    let colleges = tree.get(school);
    if (!colleges) tree.set(school, (colleges = new Map()));
    const list = colleges.get(college);
    if (list) list.push(a);
    else colleges.set(college, [a]);
  }
  return [...tree]
    .map(([name, colleges]) => {
      const groups = [...colleges].map(([college, list]) => ({
        name: college,
        advisors: [...list].sort(byPriority),
      }));
      const all = groups.flatMap((g) => g.advisors);
      return {
        name,
        colleges: groups,
        count: all.length,
        tone: advisorTone(all),
        last: all
          .map((a) => a.lastAt)
          .filter(Boolean)
          .sort()
          .pop() ?? "",
      };
    })
    .sort((a, b) => schoolRank(a.name) - schoolRank(b.name));
}

/** 两个 YYYY-MM-DD 相差的天数（to - from），任一侧空则返回 null */
export function daysBetween(from: string, to: string) {
  if (!from || !to) return null;
  const a = Date.parse(`${from}T00:00:00`);
  const b = Date.parse(`${to}T00:00:00`);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.round((b - a) / 86400000);
}

/** 已发信但拖太久没动静：超过 7 天就在列表里提示一句 */
export const STALE_DAYS = 7;
export function staleDays(a: AdvisorRow, today: string) {
  if (a.stage !== "已发信") return null;
  const n = daysBetween(a.lastAt || a.firstAt, today);
  return n !== null && n >= STALE_DAYS ? n : null;
}
