/** AI 文书：场景词表、事实素材块构造、事实锁数字提取。纯函数，前后端共用。 */

export type StatementSceneKey = "taocixin" | "reply" | "ps" | "interview" | "recommend";

export const STATEMENT_SCENES: {
  key: StatementSceneKey;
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

export const REPLY_INTENTS = ["接受邀请", "婉拒邀约", "咨询提问", "进度跟进"] as const;

export const INTERVIEW_DURATIONS = ["1 分钟", "3 分钟"] as const;

export const INTERVIEW_LANGS = ["中文", "英文"] as const;

export const RECOMMEND_FOCUS = ["综合素质", "科研潜力", "工程实践"] as const;

/** 面试篇幅按时长与语言折算：中文约 220 字/分钟，英文约 140 词/分钟 */
export function interviewWordLimit(duration: string, language: string): number {
  const mins = duration === "3 分钟" ? 3 : 1;
  return mins * (language === "英文" ? 140 : 220);
}

export function sceneMeta(key: string) {
  return STATEMENT_SCENES.find((s) => s.key === key) ?? STATEMENT_SCENES[0];
}

export type StatementProfile = {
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

export type StatementExp = { id: number; type: string; title: string; period: string; description: string; evidence: string };
export type StatementAward = { id: number; date: string; org: string; content: string; level: string; grade: string };

export type FactsInput = {
  profile: StatementProfile;
  experiences: StatementExp[];
  awards: StatementAward[];
};

/** 成绩摘要：非空字段逐项带标签 */
export function gradesLines(profile: StatementProfile): string[] {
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
      if (e.evidence) lines.push(`  佐证：${e.evidence}`);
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

/** 生成工具名 → 前端显示名（执行记录与系统提示词共用） */
export const AI_TOOL_LABELS: Record<string, string> = {
  get_profile: "档案全档",
  search_experiences: "经历素材",
  search_awards: "荣誉奖项",
  search_materials: "材料库",
  search_mails: "往来信",
  ask_user: "意图澄清",
  write_doc: "写入邮件",
};

/** ask_user 的一道待答问题（ZCode elicitation 同构：单选/多选 + 编号选项行 + 编号自定义回答行） */
export type PendingQuestion = {
  question: string;
  /** 2~4 个可选项；空数组 = 仅自定义回答行 */
  options: string[];
  /** 多选题（checkbox 勾选，答案为所选项顿号拼接） */
  multiSelect?: boolean;
  /** 用户作答（提交后回填；单选=所选项，多选=所选项顿号拼接，自定义=输入文本） */
  answer?: string;
};

/** 挂起的询问：ask_user 暂停后的待答状态（快照在服务端草稿库，跨刷新/重启恢复） */
export type ParkedState = { runKey: string; questions: PendingQuestion[]; thoughtSegs: ThoughtSeg[]; exec: ExecEntry[] };

/** 工具调用入参 JSON → 执行记录展示详情（keyword 入参转「关键词「x」」，其余原样截断） */
export function formatToolDetail(detail?: string): string | undefined {
  if (!detail) return undefined;
  try {
    const j = JSON.parse(detail) as { keyword?: unknown };
    if (typeof j.keyword === "string" && j.keyword.trim()) return `关键词「${j.keyword.trim()}」`;
  } catch {}
  return detail.length > 60 ? `${detail.slice(0, 60)}…` : detail;
}

/** write_doc 流式入参提取：参数以 JSON 增量下发（{"content":"…"}），从中容错还原已生成的正文。
 *  残缺的转义序列（尾部 \、不完整 \uXXXX）等下一个增量到齐再解析 */
export function extractStreamingDoc(raw: string): string {
  const k = raw.indexOf('"content"');
  if (k === -1) return "";
  const colon = raw.indexOf(":", k + 9);
  if (colon === -1) return "";
  let i = colon + 1;
  while (i < raw.length && raw[i] !== '"') i++;
  if (i >= raw.length) return "";
  i += 1;
  let out = "";
  while (i < raw.length) {
    const ch = raw[i];
    if (ch === '"') break;
    if (ch !== "\\") {
      out += ch;
      i += 1;
      continue;
    }
    const n = raw[i + 1];
    if (n === undefined) break;
    if (n === '"') { out += '"'; i += 2; }
    else if (n === "\\") { out += "\\"; i += 2; }
    else if (n === "/") { out += "/"; i += 2; }
    else if (n === "n") { out += "\n"; i += 2; }
    else if (n === "t") { out += "\t"; i += 2; }
    else if (n === "r") { out += "\r"; i += 2; }
    else if (n === "u") {
      const hex = raw.slice(i + 2, i + 6);
      if (!/^[0-9a-fA-F]{4}$/.test(hex)) break;
      out += String.fromCharCode(parseInt(hex, 16));
      i += 6;
    } else { out += n; i += 2; }
  }
  return out;
}

/** 档案的结构化子集（去掉联系方式/住址/家庭/总结等自由文本与隐私字段）——写作素材块用 */
export function profileCore(p: StatementProfile): StatementProfile {
  return {
    name: p.name,
    school: p.school,
    college: p.college,
    major: p.major,
    degree: p.degree,
    enrollYear: p.enrollYear,
    graduationYear: p.graduationYear,
    gpa: p.gpa,
    gpaScale: p.gpaScale,
    rank: p.rank,
    rankTotal: p.rankTotal,
    rankAll: p.rankAll,
    rankAllTotal: p.rankAllTotal,
    cet4: p.cet4,
    cet6: p.cet6,
    ielts: p.ielts,
    toefl: p.toefl,
    gre: p.gre,
    gender: "", hometown: "", birthDate: "", ethnicity: "", politicalStatus: "",
    phone: "", email: "", summary: "", studyWork: "[]", family: "[]", tags: "[]",
  };
}

/** 事实锁：正文中出现、但事实素材里没有的数字 */
export function unknownNumbers(content: string, factsText: string): string[] {
  const known = new Set(extractNumbers(factsText));
  return extractNumbers(content).filter((n) => !known.has(n));
}

/** 默认标题：按场景 + 目标/导师生成 */
export function defaultTitle(
  scene: string,
  ctx: { advisorName?: string; school?: string; profileName?: string },
): string {
  const meta = sceneMeta(scene);
  // 按场景语义取归属：套磁/回复 → 导师（名字后补「老师」尊称，名字已带称谓则不重复），
  // 陈述/面试/推荐 → 目标院校
  let who = "";
  if (meta.needAdvisor && ctx.advisorName) {
    const advisor = /(老师|教授|导师|院士|研究员)$/.test(ctx.advisorName)
      ? ctx.advisorName
      : `${ctx.advisorName}老师`;
    who = `-致${advisor}`;
  } else if (meta.needTarget && ctx.school) {
    who = `-${ctx.school}`;
  }
  return `${meta.label}${who}${ctx.profileName ? `-${ctx.profileName}` : ""}`;
}

// —— 工作台数据形状与展示词表（编辑器与子组件共用）——

export type MailPreview = { advisorId: number; direction: string; subject: string; body: string; sentAt: string };
export type MaterialFile = { id: number; name: string; category: string; ext: string; size: number };
/** 发送时随指令传递的附件芯片 */
export type Attachment = { id: number; name: string };

export type DocRow = {
  id: number;
  scene: string;
  title: string;
  advisorId: number | null;
  targetId: number | null;
  content: string;
  facts: string;
  messages: string;
  lastAction: string;
  archivedAt: string | null;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
};

/** 版本图谱节点（StatementCommit）的 diff 片段 */
export type CommitHunk = { type: "add" | "del" | "ctx" | "more"; text: string };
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

/** 对话轮次：user = 用户指令/模板，assistant = 当轮产出（action 记录动作；ask 非空为意图澄清询问卡；thought 为本轮模型思考全文） */
/** 执行记录条目（ZCode 同款）：工具调用与意图澄清都进当轮 assistant 消息的 exec，折叠列表可回看 */
export type ExecEntry = {
  kind: "tool" | "ask";
  /** 展示名：工具用中文标签（AI_TOOL_LABELS），ask 固定「意图澄清」 */
  label: string;
  /** 工具：查询关键词；ask：问题全文 */
  detail?: string;
  /** 结果：工具「取回 N 字 / 无匹配 / 失败 · 原因」；ask「已回答：X」（作答时回填） */
  out?: string;
  tone?: "ok" | "fail" | "ask";
  at: string;
};

/** 划选摘录引用（可多选，ZCode 同款限额 ≤8 条/单条 ≤8000 字/总 ≤16000 字）：来源标签 + 段落号（null=非正文来源）+ 就近上下文（仅思考/邮件摘录缓存，正文摘录不缓存——当前稿全文已随 prompt 注入） */
export type QuoteSelection = { id: string; label: string; text: string; para: number | null; context?: string };

/** 思考分段（ZCode：思考按消息内出现顺序渲染成独立块）：段 0 = 询问前，段 n = 第 n 次作答续跑后的思考 */
export type ThoughtSeg = { text: string; ms?: number };

export type ChatMsg = {
  role: "user" | "assistant" | "system";
  at: string;
  /** 正文（旧轮次=产出正文；输出分工后正文走 write_doc 进版本链，assistant 轮此字段为空） */
  content: string;
  /** agent 对话区说明（输出分工：文本回复只在对话区，与正文分离） */
  note?: string;
  action?: string;
  /** 意图澄清：answer 非空 = 已作答（卡片锁定，ZCode 式答完即史） */
  ask?: { question: string; options: string[]; answer?: string; answeredAt?: string };
  /** 本轮执行记录：工具调用 + 询问，随消息落库 */
  exec?: ExecEntry[];
  /** 思考分段：渲染顺序 = 段0 → 问答记录 → 段1.. → 正文（ZCode 同序）；旧数据的 thought/thoughtMs 读时折算成单段 */
  thoughtSegs?: ThoughtSeg[];
  /** 旧数据思考单字段（读兼容，新写入一律 thoughtSegs） */
  thought?: string;
  thoughtMs?: number;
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

export const RECOMMEND_ROLES = ["任课教师", "科研指导老师", "班主任", "竞赛指导老师"];

export const PS_FOCUS = ["科研", "工程", "综合"];

/** 消息/会话时间（ZCode Hgn 口径）：当天 HH:mm；昨天「昨天 HH:mm」；同年「M月d日 HH:mm」；跨年带年份 */
export function formatChatTime(iso: string, now = Date.now()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const base = new Date(now);
  const time = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  if (sameDay(d, base)) return time;
  const yesterday = new Date(base);
  yesterday.setDate(base.getDate() - 1);
  if (sameDay(d, yesterday)) return `昨天 ${time}`;
  const monthDay = `${d.getMonth() + 1}月${d.getDate()}日 ${time}`;
  return d.getFullYear() === base.getFullYear() ? monthDay : `${d.getFullYear()}年${monthDay}`;
}
