/** AI 文书生成的只读工具池：实现 + 元数据在一处，启用名单在 AiSetting（tools:<场景模板 id>）。
 *  代码里的 SEED 分配只是首次运行的种子——运行时以数据库为准；路由层断言本池全部只读，
 *  写工具后续接入时在池中单独登记（readOnly: false）并走确认门。 */
import { tool, type ToolSet } from "ai";
import { z } from "zod";
import { prisma } from "@/lib/prisma";

const cap = (s: string | null | undefined, n: number) => {
  const t = (s ?? "").trim();
  return t.length > n ? `${t.slice(0, n)}…` : t;
};
const kw = (keyword: string | undefined) => keyword?.trim().toLowerCase() || "";
const hit = (fields: (string | null | undefined)[], k: string) => k && fields.some((s) => (s ?? "").toLowerCase().includes(k));

export const statementTools = {
  get_profile: tool({
    description:
      "读取本人档案的全部字段：基本信息、学校专业、学历年份、成绩、联系方式、档案与户口、邮寄地址、个人总结、学习工作经历、家庭成员、标签。写任何正文前建议先调用一次。",
    inputSchema: z.object({}),
    execute: async () => {
      const p = await prisma.profile.findFirst();
      if (!p) return "（档案为空）";
      const j = (s: string) => {
        try {
          return JSON.parse(s) as unknown[];
        } catch {
          return [];
        }
      };
      const lines: string[] = ["【档案全档】"];
      const basic = [p.name, p.gender, p.ethnicity, p.birthDate, p.hometown, p.politicalStatus].filter(Boolean);
      if (basic.length) lines.push(`基本信息：${basic.join(" / ")}`);
      const school = [p.school, p.college, p.major, p.degree].filter(Boolean);
      if (school.length) lines.push(`学校专业：${school.join(" / ")}`);
      const years = [p.enrollYear && `${p.enrollYear} 入学`, p.graduationYear && `${p.graduationYear} 毕业`].filter(Boolean);
      if (years.length) lines.push(`学制年份：${years.join("，")}`);
      const grades = [
        p.gpa && `绩点 ${p.gpa}${p.gpaScale ? `/${p.gpaScale}` : ""}`,
        p.rank && `专业排名 ${p.rank}${p.rankTotal ? `/${p.rankTotal}` : ""}`,
        p.rankAll && `年级排名 ${p.rankAll}${p.rankAllTotal ? `/${p.rankAllTotal}` : ""}`,
        p.cet4 && `四级 ${p.cet4}`,
        p.cet6 && `六级 ${p.cet6}`,
        p.ielts && `雅思 ${p.ielts}`,
        p.toefl && `托福 ${p.toefl}`,
        p.gre && `GRE ${p.gre}`,
      ].filter(Boolean);
      if (grades.length) lines.push(`成绩：${grades.join("；")}`);
      if (p.phone || p.email) lines.push(`联系方式：${[p.phone, p.email].filter(Boolean).join(" / ")}`);
      const archive = [p.archiveRegion, p.archiveUnit].filter(Boolean);
      if (archive.length) lines.push(`档案存放：${archive.join(" / ")}`);
      if (p.householdRegion || p.householdAddress) lines.push(`户口：${[p.householdRegion, p.householdAddress].filter(Boolean).join(" ")}`);
      if (p.mailingAddress) lines.push(`邮寄地址：${[p.mailingAddress, p.mailingAddressZip].filter(Boolean).join(" ")}`);
      if (p.summary) lines.push(`个人总结：${p.summary}`);
      const sw = j(p.studyWork ?? "[]");
      if (sw.length) lines.push(`学习工作经历：${sw.map((x) => cap(JSON.stringify(x), 200)).join("；")}`);
      const fam = j(p.family ?? "[]");
      if (fam.length) lines.push(`家庭成员：${fam.map((x) => cap(JSON.stringify(x), 120)).join("；")}`);
      const tags = j(p.tags ?? "[]");
      if (tags.length) lines.push(`标签：${tags.map(String).join("、")}`);
      return lines.join("\n");
    },
  }),

  search_experiences: tool({
    description: "检索本人经历素材（科研/竞赛/实习/实践等），返回编号、类型、标题、时间、简介与对应奖励。可传关键词过滤；不传返回全部。",
    inputSchema: z.object({ keyword: z.string().optional().describe("标题、类型、简介或对应奖励中的关键词") }),
    execute: async ({ keyword }) => {
      const k = kw(keyword);
      const list = await prisma.experience.findMany({ orderBy: { id: "asc" } });
      const hits = k ? list.filter((e) => hit([e.title, e.type, e.period, e.description, e.evidence], k)) : list;
      if (!hits.length) return "（无匹配经历）";
      return hits
        .map((e) => {
          const head = [`#${e.id}`, e.type, e.title, e.period ? `（${e.period}）` : ""].filter(Boolean).join(" ");
          const body = [e.description && `简介：${cap(e.description, 400)}`, e.evidence && `对应奖励：${cap(e.evidence, 200)}`].filter(Boolean).join("\n");
          return [head, body].filter(Boolean).join("\n");
        })
        .join("\n\n");
    },
  }),

  search_awards: tool({
    description: "检索本人荣誉奖项，返回编号、日期、内容、级别与等第。可传关键词过滤；不传返回全部。",
    inputSchema: z.object({ keyword: z.string().optional().describe("内容、级别或组织中的关键词") }),
    execute: async ({ keyword }) => {
      const k = kw(keyword);
      const list = await prisma.award.findMany({ orderBy: { id: "asc" } });
      const hits = k ? list.filter((a) => hit([a.content, a.level, a.grade, a.org, a.date], k)) : list;
      if (!hits.length) return "（无匹配荣誉）";
      return hits
        .map((a) => {
          const head = [a.date, a.level, a.grade].filter(Boolean).join("，");
          return `#${a.id} ${a.content}${head ? `（${head}，${a.org}）` : ""}`;
        })
        .join("\n");
    },
  }),

  search_materials: tool({
    description: "检索材料库文件清单（名称/分类/分组/类型/页码）。只有文件元数据，不含文件正文内容。",
    inputSchema: z.object({ keyword: z.string().optional().describe("名称、分类或分组中的关键词") }),
    execute: async ({ keyword }) => {
      const k = kw(keyword);
      const list = await prisma.material.findMany({ orderBy: { sortOrder: "asc" } });
      const hits = k ? list.filter((m) => hit([m.name, m.category, m.group, m.kind], k)) : list;
      if (!hits.length) return "（无匹配材料）";
      return hits
        .slice(0, 40)
        .map((m) => `#${m.id}〔${m.category}${m.group ? `/${m.group}` : ""}〕${m.name}（${m.ext || "?"}${m.pageNo ? `，${m.pageNo} 页` : ""}）`)
        .join("\n");
    },
  }),

  search_mails: tool({
    description: "检索与导师的往来信，返回方向（收/发）、主题与正文摘要，按时间倒序取最近 10 封。可传关键词过滤。",
    inputSchema: z.object({ keyword: z.string().optional().describe("主题或正文中的关键词") }),
    execute: async ({ keyword }) => {
      const k = kw(keyword);
      const list = await prisma.advisorMail.findMany({ orderBy: { createdAt: "desc" }, take: 50 });
      const hits = k ? list.filter((m) => hit([m.subject, m.body], k)) : list;
      if (!hits.length) return "（无匹配往来信）";
      return hits
        .slice(0, 10)
        .map((m) => `#${m.id}〔${m.direction === "in" ? "收" : "发"}〕${m.subject || "（无主题）"}：${cap(m.body, 200)}`)
        .join("\n\n");
    },
  }),
} as const;

/** 按场景的种子分配（仅首次运行兜底；运行时以 AiSetting 的 tools:<模板 id> 为准）。
 *  档案/经历/荣誉已全量直给，数据类工具默认不挂；需要时在 AiSetting 名单里加回即可。 */
const SEED: Record<string, string[]> = {
  "statement-taocixin": ["search_materials"],
  "statement-reply": ["search_mails"],
  "statement-ps": ["search_materials"],
  "statement-interview": ["search_materials"],
  "statement-recommend": ["search_materials"],
};

/** 工具池展示元数据（AI 中心工具箱页用）：短名、一句话说明、数据源 */
export const TOOL_META: Record<string, { label: string; desc: string; source: string }> = {
  get_profile: { label: "读取档案", desc: "档案全档：基本信息、成绩、经历、家庭成员", source: "档案" },
  search_experiences: { label: "检索经历", desc: "科研/竞赛/实习/实践条目，支持关键词", source: "经历" },
  search_awards: { label: "检索荣誉", desc: "荣誉奖项条目，支持关键词", source: "荣誉" },
  search_materials: { label: "检索材料库", desc: "文件清单元数据（不含文件正文）", source: "材料库" },
  search_mails: { label: "检索往来信", desc: "与导师的往来信摘要，最近 10 封", source: "往来信" },
};

/** 展示用：场景的有效工具名单 + 是否为 AiSetting 自定义（无配置回落种子，过滤掉池外名字） */
export async function resolveToolNames(templateId: string): Promise<{ names: string[]; custom: boolean }> {
  const row = await prisma.aiSetting.findUnique({ where: { key: `tools:${templateId}` } });
  if (row?.value) {
    try {
      const list = JSON.parse(row.value) as unknown;
      if (Array.isArray(list) && list.length && list.every((n) => typeof n === "string")) {
        return { names: list.filter((n) => n in statementTools), custom: true };
      }
    } catch {}
  }
  return { names: [...(SEED[templateId] ?? [])], custom: false };
}

/** 组装本轮可用工具：AiSetting 名单 → 无配置回落种子 → 与工具池求交集 */
export async function resolveTools(templateId: string): Promise<ToolSet> {
  const { names } = await resolveToolNames(templateId);
  return Object.fromEntries(names.map((n) => [n, statementTools[n as keyof typeof statementTools]])) as ToolSet;
}
