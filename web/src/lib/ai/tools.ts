import "server-only";

import { tool, type Tool, type ToolSet } from "ai";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import type { SessionAttachment } from "@/lib/ai/session-attachments-shared";
import { TOOL_METADATA, type ArtifactToolId, type ToolId, type ToolMetadata } from "@/lib/ai/tool-meta";

const cap = (s: string | null | undefined, n: number) => {
  const t = (s ?? "").trim();
  return t.length > n ? `${t.slice(0, n)}…` : t;
};
const kw = (keyword: string | undefined) => keyword?.trim().toLowerCase() || "";
const hit = (fields: (string | null | undefined)[], k: string) => k && fields.some((s) => (s ?? "").toLowerCase().includes(k));

const STATIC_TOOLS = {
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
      const contact = [p.phone, p.email].filter(Boolean);
      if (contact.length) lines.push(`联系方式：${contact.join(" / ")}`);
      const archive = [p.archiveRegion, p.archiveUnit].filter(Boolean);
      if (archive.length) lines.push(`档案存放：${archive.join(" / ")}`);
      const household = [p.householdRegion, p.householdAddress].filter(Boolean);
      if (household.length) lines.push(`户口：${household.join(" ")}`);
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
};

const RECRUITING = ["明确招生", "名额未知", "名额已满", "不招生"] as const;
const STAGES = ["待联系", "已发信", "待确认", "已接受", "已婉拒"] as const;
const changeSchema = z.object({ to: z.string().nullable(), evidence: z.string().default("") });

const advisorExtractSchema = z.object({
  title: changeSchema.nullable(),
  field: changeSchema.nullable(),
  recruiting: z.object({ to: z.enum(RECRUITING).nullable(), evidence: z.string().default("") }).nullable(),
  stage: z.object({ to: z.enum(STAGES).nullable(), evidence: z.string().default("") }).nullable(),
  note: z.string().default(""),
});
export type AdvisorExtractInput = z.infer<typeof advisorExtractSchema>;

const attachmentNamesSchema = z.object({
  names: z.array(z.string().min(1)).min(1).max(8).describe("要获取正文的附件名（1~8 个，可批量）"),
});
const quizInputSchema = z.object({
  count: z.number().int().min(1).max(10).default(5).describe("题量，1~10"),
  types: z.array(z.enum(["single", "multiple", "judge", "fill"])).max(4).optional().describe("题型，留空=单选/判断混合"),
  difficulty: z.number().int().min(1).max(3).optional().describe("难度，1 易 2 中 3 难"),
  focus: z.string().max(200).optional().describe("聚焦的知识点"),
});
type QuizToolInput = z.infer<typeof quizInputSchema>;
const askUserSchema = z.object({
  questions: z.array(z.object({
    question: z.string().describe("一句话问题"),
    options: z.array(z.string().min(1)).max(4).optional().describe("2~4 个可选项，给不出合适选项则不传"),
    multiSelect: z.boolean().optional().describe("该题可多选（默认单选）"),
  })).min(1).max(3).describe("1~3 道待确认问题"),
});
type AskUserInput = z.infer<typeof askUserSchema>;

type StoredFile = { buf: Buffer; ext: string };
type ToolBuildContext = {
  attachment?: {
    entries: SessionAttachment[];
    source: "material" | "courseware";
    readStored: (source: "material" | "courseware", id: number) => Promise<StoredFile | null>;
    extractText: (buf: Buffer, ext: string) => Promise<{ text: string }>;
    maxChars: number;
  };
  quiz?: { generate: (input: QuizToolInput) => Promise<{ added: number; skipped: number }> };
  ask?: { execute: (input: AskUserInput, options: { toolCallId: string }) => Promise<string> };
  artifact?: { description: string; contentDescription?: string };
};

type ToolImplementation = { tool: Tool } | { create: (context: ToolBuildContext) => Tool };
export type RegisteredTool = ToolMetadata & (
  | { tool: Tool; create?: never }
  | { create: (context: ToolBuildContext) => Tool; tool?: never }
  | { tool?: never; create?: never }
);

function createAttachmentTool(context: ToolBuildContext): Tool {
  const attachment = context.attachment;
  if (!attachment) throw new Error("read_attachment 缺少会话附件上下文");
  const subject = attachment.source === "courseware" ? "课件/附件" : "附件";
  return tool({
    description: `获取本会话${subject}的正文内容（文档类）。names 传附件名（清单里的名字），一次可传多个（批量返回）。图片不走本工具——清单里标「已随消息提供」的图片已随历史消息给出。`,
    inputSchema: attachmentNamesSchema,
    execute: async ({ names }) => {
      const blocks: string[] = [];
      const misses: string[] = [];
      for (const raw of names.slice(0, 8)) {
        const name = raw.trim().slice(0, 120);
        if (!name) continue;
        const matches = attachment.entries.filter((e) => e.name === name && !e.cleared);
        if (matches.some((e) => e.kind === "image")) {
          blocks.push(`<附件 name="${name}">（图片不走工具：已随消息提供，直接看历史消息里的图）</附件>`);
          continue;
        }
        if (!matches.length) {
          misses.push(name);
          continue;
        }
        for (const entry of matches) {
          let text = entry.text ?? "";
          let failure = "";
          if (!text && entry.sourceId != null) {
            const file = await attachment.readStored(attachment.source, entry.sourceId).catch(() => null);
            if (file) {
              try {
                text = (await attachment.extractText(file.buf, file.ext)).text;
              } catch (error) {
                failure = error instanceof Error ? error.message : "附件读取失败";
              }
            }
          }
          const label = matches.length > 1 ? `${name}（${entry.key}）` : name;
          blocks.push(
            text
              ? `<附件 name="${label}">\n${text.slice(0, attachment.maxChars)}\n</附件>`
              : `<附件 name="${label}">（${failure ? `附件读取失败：${failure}` : "本附件没有可用正文：提取不到文字且原件不在库内"}）</附件>`,
          );
        }
      }
      const liveDocs = attachment.entries.filter((e) => e.kind === "doc" && !e.cleared);
      const missNote = misses.length
        ? `\n\n以下附件未找到：${misses.join("、")}。${liveDocs.length ? `现存可用附件：${liveDocs.map((e) => e.name).join("、")}` : "会话里目前没有文档附件（可能已被清除或过期）。"}请核对名称后重试，不要杜撰内容。`
        : "";
      return (blocks.length ? blocks.join("\n\n") : "（没有取到任何附件正文）") + missNote;
    },
  });
}

function createArtifactTool(id: ArtifactToolId, context: ToolBuildContext): Tool {
  if (!context.artifact) throw new Error(`${id} 缺少工件上下文`);
  return tool({
    description: context.artifact.description,
    inputSchema: z.object({ content: z.string().describe(context.artifact.contentDescription ?? "完整新版正文") }),
    execute: async () => "已写入。",
  });
}

const IMPLEMENTATIONS: Partial<Record<ToolId, ToolImplementation>> = {
  get_profile: { tool: STATIC_TOOLS.get_profile },
  search_experiences: { tool: STATIC_TOOLS.search_experiences },
  search_awards: { tool: STATIC_TOOLS.search_awards },
  search_materials: { tool: STATIC_TOOLS.search_materials },
  search_mails: { tool: STATIC_TOOLS.search_mails },
  read_attachment: { create: createAttachmentTool },
  write_doc: { create: (context) => createArtifactTool("write_doc", context) },
  write_chapter: { create: (context) => createArtifactTool("write_chapter", context) },
  ask_user: {
    create: (context) => {
      if (!context.ask) throw new Error("ask_user 缺少执行回调");
      return tool({ description: "向用户提问以澄清意图。只在意图不清晰、无法动笔或继续时调用；调用后本轮即停并等待回答，不要猜测生成。questions 一次 1~3 题（相关问题可合并一次问）；每题 question 为一句话问题，options 给 2~4 个可选项（给不出合适选项可不传），multiSelect 表示该题可多选。", inputSchema: askUserSchema, execute: context.ask.execute });
    },
  },
  submit: { tool: tool({ inputSchema: advisorExtractSchema }) },
  generate_quiz_questions: {
    create: (context) => {
      if (!context.quiz) throw new Error("generate_quiz_questions 缺少出题回调");
      const quiz = context.quiz;
      return tool({
        description: "为当前章节生成练习题并加入本课程的练习题库。用户明确要求出题时调用；一次最多 10 题。不要用它讲解题目。",
        inputSchema: quizInputSchema,
        execute: async (input) => {
          const result = await quiz.generate(input);
          return `已生成 ${result.added} 题${result.skipped ? `（跳过重复 ${result.skipped} 题）` : ""}`;
        },
      });
    },
  },
};

export const AI_TOOL_REGISTRY = Object.fromEntries(
  TOOL_METADATA.map((meta) => [meta.id, { ...meta, ...IMPLEMENTATIONS[meta.id] }]),
) as unknown as Record<ToolId, RegisteredTool>;

export function createTool(id: ToolId, context: ToolBuildContext = {}): Tool {
  const implementation = AI_TOOL_REGISTRY[id];
  if (implementation.tool) return implementation.tool;
  if (!implementation.create) throw new Error(`${id} 不是可创建的 SDK Tool`);
  return implementation.create(context);
}

const SEED: Record<string, string[]> = {
  "writer-taocixin": ["search_materials"],
  "writer-reply": ["search_mails"],
  "writer-ps": ["search_materials"],
  "writer-interview": ["search_materials"],
  "writer-recommend": ["search_materials"],
};

export async function resolveToolNames(templateId: string): Promise<string[]> {
  const row = await prisma.aiSetting.findUnique({ where: { key: `tools:${templateId}` } });
  if (row?.value) {
    try {
      const list = JSON.parse(row.value) as unknown;
      if (Array.isArray(list) && list.length && list.every((n) => typeof n === "string")) {
        return list.filter((n): n is keyof typeof STATIC_TOOLS => n in STATIC_TOOLS);
      }
    } catch {}
  }
  return [...(SEED[templateId] ?? [])];
}

export async function resolveTools(templateId: string): Promise<ToolSet> {
  const names = await resolveToolNames(templateId);
  return Object.fromEntries(names.map((n) => [n, STATIC_TOOLS[n as keyof typeof STATIC_TOOLS]])) as ToolSet;
}
