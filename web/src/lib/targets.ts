/** 推免申请的批次、阶段与校级材料清单定义（纯常量，服务端/客户端共用） */

export const CHANNELS = ["夏令营", "预推免", "九推", "其它"] as const;
export type Channel = (typeof CHANNELS)[number];

/** 批次 → 路由段。侧栏与批次视图都用它，不再用 ?open= 传状态 */
export const CHANNEL_KEYS = {
  camp: "夏令营",
  pre: "预推免",
  jiu: "九推",
  other: "其它",
} as const;
export type ChannelKey = keyof typeof CHANNEL_KEYS;

/** 中文批次 → 路由段，找不到时落到 other */
export function channelKey(channel: string): ChannelKey {
  const hit = (Object.keys(CHANNEL_KEYS) as ChannelKey[]).find((k) => CHANNEL_KEYS[k] === channel);
  return hit ?? "other";
}

/** 报考类型：决定考核形式与材料侧重（学硕偏科研、专硕偏工程、直博要研究计划、工程硕博专项分硕士/博士） */
export const DEGREES = ["待确认", "学硕", "专硕", "直博", "工程硕士", "工程博士"] as const;

/**
 * 阶段按推免真实流转排序：
 * 意向 → 投材料 → 拿到入营 → 参加考核 → 出结果（优营/候补）→ 系统确认拟录取。
 * 未通过是终态分支，排在最后不进主流程。
 */
export const STAGES = [
  { key: "意向", tone: "neutral", hint: "还没投材料" },
  { key: "已报名", tone: "blue", hint: "材料已投" },
  { key: "已入营", tone: "violet", hint: "拿到入营或复试资格" },
  { key: "已面试", tone: "amber", hint: "考核结束，等结果" },
  { key: "优营", tone: "emerald", hint: "优营 / 预录取" },
  { key: "候补", tone: "orange", hint: "候补，等递补" },
  { key: "拟录取", tone: "emerald", hint: "系统里已确认" },
  { key: "未通过", tone: "red", hint: "未入营 / 未通过" },
] as const;
export type Stage = (typeof STAGES)[number]["key"];

export const STAGE_TONE: Record<string, string> = {
  neutral: "bg-neutral-100 text-neutral-600 border-neutral-200",
  blue: "bg-blue-50 text-blue-700 border-blue-200",
  violet: "bg-violet-50 text-violet-700 border-violet-200",
  amber: "bg-amber-50 text-amber-700 border-amber-200",
  emerald: "bg-emerald-50 text-emerald-700 border-emerald-200",
  orange: "bg-orange-50 text-orange-700 border-orange-200",
  red: "bg-red-50 text-red-700 border-red-200",
};

/** 阶段对应的左侧色条纯色 */
export const STAGE_BAR: Record<string, string> = {
  neutral: "bg-neutral-300",
  blue: "bg-blue-400",
  violet: "bg-violet-400",
  amber: "bg-amber-400",
  emerald: "bg-emerald-500",
  orange: "bg-orange-400",
  red: "bg-red-400",
};

/**
 * 校级材料（一所学校一套，挂在 Target 上；成绩单、证件照这类公共材料属于材料库）。
 * 不是每所学校都要齐，只列出来由用户自己填，不做进度计算。
 */
export const SCHOOL_DOCS = [
  { key: "statement", name: "个人陈述" },
  { key: "ppt", name: "面试 PPT" },
  { key: "recommend", name: "推荐信" },
] as const;
export type DocKey = (typeof SCHOOL_DOCS)[number]["key"];

/** 已备的校级材料 key 列表（Target.materials，逗号分隔） */
export function doneDocs(raw: string): DocKey[] {
  const picked = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return SCHOOL_DOCS.filter((d) => picked.includes(d.key)).map((d) => d.key);
}

/** 阶段是否属于「已经有结果」（含专业进度链的终态） */
export function isSettled(stage: string) {
  return (
    stage === "优营" ||
    stage === "候补" ||
    stage === "拟录取" ||
    stage === "未通过" ||
    stage === "不通过"
  );
}

/**
 * 专业级进度链：正在报名中/报名完成 →（未）进入复试 → 优营 / 候补 / 不通过。
 * 存在 TargetMajor.status 里，学校级状态由这些值聚合而来。
 */
export const MAJOR_STEPS = [
  "正在报名中",
  "报名完成",
  "进入复试",
  "未进复试",
  "优营",
  "候补",
  "不通过",
] as const;
export type MajorStep = (typeof MAJOR_STEPS)[number];

/** 走到「结果」这一层都算进过复试：优营 / 候补 / 不通过 都是复试之后的结论 */
const INTERVIEW_PASSED = new Set(["进入复试", "优营", "候补", "不通过", "未通过"]);
export const hasInterviewed = (status: string) => INTERVIEW_PASSED.has(status);

const STEP_RANK: Record<string, number> = {
  正在报名中: 0,
  报名完成: 0,
  已报名: 0, // 旧数据别名，等同于报名完成
  进入复试: 1,
  未进复试: 1,
  优营: 2,
  候补: 2,
  不通过: 0,
};

/** 专业状态的展示色（tone 键复用 STAGE_TONE / STAGE_BAR） */
export function majorStepTone(status: string): string {
  switch (status) {
    case "正在报名中":
    case "已报名":
      return "blue";
    case "报名完成":
    case "进入复试":
      return "violet";
    case "优营":
      return "emerald";
    case "候补":
      return "orange";
    case "未进复试":
    case "不通过":
      return "red";
    default:
      return "neutral";
  }
}

/** 学校状态 = 各专业进度聚合：取推进最远的；全部不通过才算学校未通过 */
export function schoolStatusOf(majors: { status: string }[]): string {
  const alive = majors.filter((m) => m.status !== "不通过");
  if (alive.length === 0) return majors.length > 0 ? "未通过" : "报名完成";
  return alive.reduce<string>((best, m) =>
    (STEP_RANK[m.status] ?? 0) > (STEP_RANK[best] ?? 0) ? m.status : best, "报名完成");
}

export type BarTone = "red" | "amber" | "emerald" | "blue";

/** 红终态：这条专业已经没戏了 */
export const isFailStep = (status: string) => status === "未进复试" || status === "不通过" || status === "未通过";

/**
 * 院校卡片左缘色条，只看最终结论，与「有几个专业」无关：
 * - 任一专业优营 → 绿（拿到 offer 就算赢）
 * - 无优营但有候补 → 黄（还有递补希望）
 * - 全部专业都以红收尾 → 红（整所没戏才红）
 * - 其余 → 蓝（都还在报名/考核，尚未出结果）
 */
export function schoolBarTone(majors: { status: string }[]): BarTone {
  if (majors.some((m) => m.status === "优营")) return "emerald";
  if (majors.some((m) => m.status === "候补")) return "amber";
  if (majors.length > 0 && majors.every((m) => isFailStep(m.status))) return "red";
  return "blue";
}

/** 兼容旧阶段名与新进度链的展示 tone */
export function statusTone(status: string): string {
  const stage = STAGES.find((s) => s.key === status);
  if (stage) return stage.tone;
  return majorStepTone(status);
}

/** 距离某个日期还有几天（负数=已过），空日期返回 null */
export function daysUntil(date: string): number | null {
  if (!date) return null;
  const t = Date.parse(`${date}T23:59:59`);
  if (Number.isNaN(t)) return null;
  return Math.ceil((t - Date.now()) / 86_400_000);
}

export type NextNode = { label: string; days: number };

/** 一所学校所有专业里最近的报名截止（未来才算），没有返回 null */
export function schoolNextNode(majors: { applyAt: string }[]): NextNode | null {
  let best: number | null = null;
  for (const m of majors) {
    const d = daysUntil(m.applyAt);
    if (d !== null && d >= 0 && (best === null || d < best)) best = d;
  }
  return best === null ? null : { label: "报名", days: best };
}
