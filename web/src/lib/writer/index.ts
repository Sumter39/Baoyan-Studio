/** AI 文书：场景词表、事实素材块构造、事实锁数字提取。纯函数，前后端共用。 */

export type WriterSceneKey = "taocixin" | "reply" | "ps" | "interview" | "recommend";

export const WRITER_SCENES: {
  key: WriterSceneKey;
  label: string;
  desc: string;
  needAdvisor: boolean;
  needTarget: boolean;
  /** 场景默认字数 */
  words: number;
}[] = [
  { key: "taocixin", label: "套磁信", desc: "首次联系导师的自荐信", needAdvisor: true, needTarget: false, words: 600 },
  { key: "reply", label: "回复邮件", desc: "回复导师来信，礼貌得体", needAdvisor: true, needTarget: false, words: 400 },
  { key: "ps", label: "个人陈述", desc: "申请系统的个人陈述", needAdvisor: false, needTarget: true, words: 1000 },
  { key: "interview", label: "面试介绍", desc: "面试自我介绍讲稿", needAdvisor: false, needTarget: true, words: 800 },
  { key: "recommend", label: "推荐信", desc: "以老师口吻起草", needAdvisor: false, needTarget: true, words: 800 },
];

export const INTERVIEW_DURATIONS = ["1 分钟", "2 分钟", "3 分钟", "5 分钟"] as const;

export const INTERVIEW_LANGS = ["中文", "英文"] as const;

/** 面试讲稿默认时长/语言：保研面试自我介绍通行 1 分钟与 3 分钟两版，默认给 3 分钟完整版；主体环节多为中文 */
export const INTERVIEW_DEFAULT_DURATION = "3 分钟";

/** 面试语速口径：中文 220 字/分钟，英文 140 词/分钟（篇幅折算与正文预估时长共用同一口径）；
 *  语速在讲稿设置卡按语言各自可改，这里只作默认值与合法范围 */
export const INTERVIEW_DEFAULT_SPEED: Record<"中文" | "英文", number> = { 中文: 220, 英文: 140 };

/** 语速输入钳制范围（字/词每分钟） */
export const INTERVIEW_SPEED_RANGE = { min: 60, max: 800 } as const;

export function clampInterviewSpeed(n: number): number {
  return Math.min(INTERVIEW_SPEED_RANGE.max, Math.max(INTERVIEW_SPEED_RANGE.min, Math.round(n)));
}

const interviewSpeed = (language: string, speed?: number) =>
  typeof speed === "number" && Number.isFinite(speed)
    ? speed
    : INTERVIEW_DEFAULT_SPEED[language as "中文" | "英文"] ?? INTERVIEW_DEFAULT_SPEED["中文"];

/** 面试篇幅按时长与语速折算（时长形如「3 分钟」按数字解析；语速缺省用默认口径） */
export function interviewWordLimit(duration: string, language: string, speed?: number): number {
  const mins = Number.parseInt(duration, 10) || 3;
  return mins * interviewSpeed(language, speed);
}

/** 讲稿正文 → 预估时长（分钟）：中文按字数，英文按词数（docWords 对英文数的是字符，须按空白切词） */
export function interviewMinutes(plain: string, language: string, speed?: number): number {
  if (!plain.trim()) return 0;
  const words = language === "英文" ? plain.trim().split(/\s+/).length : plain.replace(/\s+/g, "").length;
  return words / interviewSpeed(language, speed);
}

/** 预估时长的显示文本，精确到秒：如「2 分 48 秒」「48 秒」「3 分钟」（整分钟不带零头） */
export function interviewDurationLabel(plain: string, language: string, speed?: number): string {
  const total = Math.max(1, Math.round(interviewMinutes(plain, language, speed) * 60));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m === 0 ? `${s} 秒` : s === 0 ? `${m} 分钟` : `${m} 分 ${s} 秒`;
}

export function sceneMeta(key: string) {
  return WRITER_SCENES.find((s) => s.key === key) ?? WRITER_SCENES[0];
}

export type WriterProfile = {
  name: string;
  school: string;
  college: string;
  major: string;
  degree: string;
  enrollYear: string;
  graduationYear: string;
  gender: string;
  hometown: string;
  birthDate: string;
  ethnicity: string;
  politicalStatus: string;
  phone: string;
  email: string;
  summary: string;
  studyWork: string;
  family: string;
  tags: string;
  gpa: string;
  gpaScale: string;
  rank: string;
  rankTotal: string;
  rankAll: string;
  rankAllTotal: string;
  cet4: string;
  cet6: string;
  ielts: string;
  toefl: string;
  gre: string;
};

/** 档案 JSON 字符串字段 → 数组（family/studyWork/tags 共用） */
const jArr = (s: string): unknown[] => {
  try {
    const v = JSON.parse(s);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};
const capItem = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

export type WriterExp = { id: number; type: string; title: string; period: string; description: string; evidence: string };
export type WriterAward = { id: number; date: string; org: string; content: string; level: string; grade: string };

export type FactsInput = {
  profile: WriterProfile;
  experiences: WriterExp[];
  awards: WriterAward[];
};

/** 成绩摘要：非空字段逐项带标签 */
export function gradesLines(profile: WriterProfile): string[] {
  const out: string[] = [];
  if (profile.gpa) out.push(`学分绩点 ${profile.gpa}${profile.gpaScale ? `/${profile.gpaScale}` : ""}`);
  if (profile.rank) out.push(`专业排名 ${profile.rank}${profile.rankTotal ? `/${profile.rankTotal}` : ""}`);
  if (profile.rankAll) out.push(`年级排名 ${profile.rankAll}${profile.rankAllTotal ? `/${profile.rankAllTotal}` : ""}`);
  if (profile.cet4) out.push(`四级 ${profile.cet4}`);
  if (profile.cet6) out.push(`六级 ${profile.cet6}`);
  if (profile.ielts) out.push(`雅思 ${profile.ielts}`);
  if (profile.toefl) out.push(`托福 ${profile.toefl}`);
  if (profile.gre) out.push(`GRE ${profile.gre}`);
  return out;
}

/** 【事实素材】块：唯一可信来源，提示词与事实锁共用同一份。
 *  档案全集 + 全部经历/荣誉默认注入；展示哪些内容由用户指令决定，素材块只负责事实的完整与真实。 */
export function factsBlock(input: FactsInput): string {
  const { profile, experiences, awards } = input;
  const lines: string[] = ["【事实素材 · 唯一可信来源】"];

  lines.push("一、本人档案");
  if (profile.name) lines.push(`- 姓名：${profile.name}`);
  const schoolLine = [profile.school, profile.college, profile.major].filter(Boolean).join(" / ");
  if (schoolLine) lines.push(`- 学校/学院/专业：${schoolLine}`);
  const yearsLine = [profile.degree, profile.enrollYear && `${profile.enrollYear} 入学`, profile.graduationYear && `${profile.graduationYear} 毕业`].filter(Boolean).join("，");
  if (yearsLine) lines.push(`- 学制年份：${yearsLine}`);

  const grades = gradesLines(profile);
  if (grades.length) lines.push(`- 成绩：${grades.join("；")}`);
  if (profile.gender || profile.hometown || profile.birthDate || profile.ethnicity || profile.politicalStatus) {
    lines.push(`- 基本信息：${[profile.gender, profile.ethnicity, profile.birthDate, profile.hometown, profile.politicalStatus].filter(Boolean).join(" / ")}`);
  }
  if (profile.phone || profile.email) lines.push(`- 联系方式：${[profile.phone, profile.email].filter(Boolean).join(" / ")}`);
  if (profile.summary) lines.push(`- 个人总结：${profile.summary}`);
  const sw = jArr(profile.studyWork);
  if (sw.length) lines.push(`- 学习工作经历：${sw.map((x) => capItem(JSON.stringify(x), 200)).join("；")}`);
  const fam = jArr(profile.family);
  if (fam.length) lines.push(`- 家庭成员：${fam.map((x) => capItem(JSON.stringify(x), 120)).join("；")}`);
  const tags = jArr(profile.tags);
  if (tags.length) lines.push(`- 标签：${tags.map(String).join("、")}`);

  if (experiences.length) {
    lines.push("二、经历素材");
    for (const e of experiences) {
      const head = [e.period, e.type, e.title].filter(Boolean).join("，");
      lines.push(`- ${head}`);
      if (e.description) lines.push(`  简介：${e.description}`);
      if (e.evidence) lines.push(`  对应奖励：${e.evidence}`);
    }
  }

  if (awards.length) {
    lines.push("三、荣誉奖项");
    for (const a of awards) {
      const head = [a.date, a.level, a.grade].filter(Boolean).join("，");
      lines.push(`- ${a.content}${head ? `（${head}，${a.org}）` : ""}`);
    }
  }

  return lines.join("\n");
}

/** 数字提取（去重保序，保留小数与千分位原样） */
export function extractNumbers(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/\d[\d,]*(?:\.\d+)?/g)) {
    const n = m[0].replace(/,/g, "");
    if (n.length >= 2 && !out.includes(n)) out.push(n);
  }
  return out;
}

/** 事实锁：正文中出现、但事实素材里没有的数字 */
export function unknownNumbers(content: string, factsText: string): string[] {
  const known = new Set(extractNumbers(factsText));
  return extractNumbers(content).filter((n) => !known.has(n));
}

/** 默认标题：按场景 + 导师/院校专业/推荐人生成。这是用户自己的管理界面，不带本人姓名 */
export function defaultTitle(
  scene: string,
  ctx: { advisorName?: string; school?: string; majorName?: string; recommender?: string },
): string {
  const meta = sceneMeta(scene);
  // 按场景语义取归属：套磁/回复 → 导师（名字后补「老师」尊称，名字已带称谓则不重复），
  // 陈述/面试 → 院校 + 专业；推荐信 → 院校 + 推荐人姓名（未填落专业名），推荐人是同校多封时真正的区分维度
  let who = "";
  if (meta.needAdvisor && ctx.advisorName) {
    const advisor = /(老师|教授|导师|院士|研究员)$/.test(ctx.advisorName)
      ? ctx.advisorName
      : `${ctx.advisorName}老师`;
    who = `-致${advisor}`;
  } else if (meta.needTarget && ctx.school) {
    who = `-${ctx.school}`;
    const detail = scene === "recommend" && ctx.recommender ? ctx.recommender : ctx.majorName;
    if (detail) who += `-${detail}`;
  }
  return `${meta.label}${who}`;
}

// —— 工作台数据形状与展示词表（编辑器与子组件共用）——

export type MailPreview = { id: number; advisorId: number; direction: string; subject: string; body: string; html: string; sentAt: string };

/** 往来信纯文本的紧凑口径：CRLF 归一、丢掉空行与 \xa0 占位行（htmlToText 的块级转换会在段间留 \n\n）。
 *  往来邮件卡展示与 threadBlock 注入共用，避免纯文本视图整篇都是空行 */
export function compactMailBody(body: string): string {
  return body
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .join("\n");
}

/** 往来信 → 注入文本（按时间正序，旧 → 新）：【方向人 日期】主题 + 截断正文。
 *  服务端 prompt 注入与前端事实锁基线共用同一构造，保证两端看到的往来内容一致 */
export function threadBlock(
  mails: { direction: string; subject: string; body: string; sentAt: string | Date }[],
  advisorName: string,
  bodyCap = 1200,
): string {
  return [...mails]
    .sort((a, b) => new Date(a.sentAt).getTime() - new Date(b.sentAt).getTime())
    .map((m) => {
      const date = new Date(m.sentAt).toISOString().slice(0, 10);
      return `【${m.direction === "in" ? advisorName || "老师" : "我"} ${date}】${m.subject || "（无主题）"}\n${compactMailBody(m.body).slice(0, bodyCap)}`;
    })
    .join("\n\n");
}
/** 发送时随指令传递的附件：key 是会话附件条目标识，ext 供服务端分派图片/文档，text/empty 是 /api/ai/extract 的解析结果 */
export type Attachment = { id?: number; name: string; ext?: string; key?: string; text?: string; empty?: boolean; size?: number };

export type DocRow = {
  id: number;
  scene: string;
  title: string;
  advisorId: number | null;
  targetId: number | null;
  content: string;
  facts: string;
  messages: string;
  /** 会话附件 JSON（跨轮可见的附件存留，引用计数管理） */
  attachments: string;
  lastAction: string;
  archivedAt: string | null;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
};

/** 版本图谱节点（StatementCommit）的展示行 */
export type CommitRow = {
  id: number;
  parentId: number | null;
  at: string;
  action: string;
  content: string;
  patch: string | null;
  additions: number;
  deletions: number;
  words: number;
  messageIndex: number | null;
};

/** 历史会话条目与图谱节点的动作标签（init 不设标签——节点展示具体内容，不写「初始」） */
export const ACTION_LABEL: Record<string, string> = {
  generate: "生成",
  chat: "对话",
  polish: "润色",
  expand: "扩写",
  rewrite: "重写",
  save: "编辑",
  restore: "恢复",
};

export const RECOMMEND_ROLES = ["任课教师", "科研导师", "竞赛导师", "班主任"];

/** 推荐信推荐人职称预设：高校与科研院所通行职称，其余走下拉自定义 */
export const RECOMMEND_TITLES = ["教授", "副教授", "研究员", "副研究员"] as const;

/** 推荐信申请层次预设：保研语境主要是硕士与直博，其余走下拉自定义 */
export const RECOMMEND_LEVELS = ["硕士", "直博"] as const;

/** 会话列表行时间（天粒度）：当天显 HH:mm，非当天只显日期不带时刻 */
export function formatSessionTime(iso: string, now = Date.now()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const base = new Date(now);
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  if (sameDay(d, base)) {
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }
  const yesterday = new Date(base);
  yesterday.setDate(base.getDate() - 1);
  if (sameDay(d, yesterday)) return "昨天";
  const monthDay = `${d.getMonth() + 1}月${d.getDate()}日`;
  return d.getFullYear() === base.getFullYear() ? monthDay : `${d.getFullYear()}年${monthDay}`;
}
