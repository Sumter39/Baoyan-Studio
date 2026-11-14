import { prisma } from "@/lib/prisma";
import { defaultTitle, factsBlock, sceneMeta, type StatementAward, type StatementExp, type StatementProfile } from "@/lib/statement";

export const maxDuration = 120;

type GenerateBody = {
  scene?: string;
  advisorId?: number;
  targetId?: number;
  expIds?: number[];
  awdIds?: number[];
  wordLimit?: number;
  intent?: string;
  duration?: string;
  language?: string;
  role?: string;
  focus?: string;
  mode?: "generate" | "polish" | "expand" | "rewrite";
  current?: string;
};

/** 五个场景共用的事实与上下文装配：档案/经历/荣誉 → 事实素材块 → 目标上下文 */
export async function buildStatementContext(body: GenerateBody) {
  const scene = body.scene ?? "taocixin";
  const meta = sceneMeta(scene);
  const [profile, allExps, allAwds, target, advisor] = await Promise.all([
    prisma.profile.findFirst(),
    prisma.experience.findMany({ orderBy: { id: "asc" } }),
    prisma.award.findMany({ orderBy: { id: "asc" } }),
    body.targetId ? prisma.target.findUnique({ where: { id: body.targetId } }) : Promise.resolve(null),
    body.advisorId ? prisma.advisor.findUnique({ where: { id: body.advisorId } }) : Promise.resolve(null),
  ]);
  if (meta.needAdvisor && !advisor) throw new Error("该场景需要先选择导师");
  if (meta.needTarget && !target) throw new Error("该场景需要先选择目标院校");

  const profileView: StatementProfile = {
    name: profile?.name ?? "",
    school: profile?.school ?? "",
    college: profile?.college ?? "",
    major: profile?.major ?? "",
    degree: profile?.degree ?? "",
    enrollYear: profile?.enrollYear ?? "",
    graduationYear: profile?.graduationYear ?? "",
    gender: profile?.gender ?? "",
    hometown: profile?.hometown ?? "",
    birthDate: profile?.birthDate ?? "",
    ethnicity: profile?.ethnicity ?? "",
    politicalStatus: profile?.politicalStatus ?? "",
    phone: profile?.phone ?? "",
    email: profile?.email ?? "",
    summary: profile?.summary ?? "",
    studyWork: profile?.studyWork ?? "[]",
    family: profile?.family ?? "[]",
    tags: profile?.tags ?? "[]",
    gpa: profile?.gpa ?? "",
    gpaScale: profile?.gpaScale ?? "",
    rank: profile?.rank ?? "",
    rankTotal: profile?.rankTotal ?? "",
    rankAll: profile?.rankAll ?? "",
    rankAllTotal: profile?.rankAllTotal ?? "",
    cet4: profile?.cet4 ?? "",
    cet6: profile?.cet6 ?? "",
    ielts: profile?.ielts ?? "",
    toefl: profile?.toefl ?? "",
    gre: profile?.gre ?? "",
  };

  // 写作素材 = 用户勾选的子集（限定展示范围）；回复场景的素材是往来邮件而非经历/荣誉，一律不注入
  const noMaterials = scene === "reply";
  const expIds = noMaterials ? [] : (body.expIds ?? []).filter((id) => allExps.some((e) => e.id === id));
  const awdIds = noMaterials ? [] : (body.awdIds ?? []).filter((id) => allAwds.some((a) => a.id === id));
  const input = {
    profile: profileView,
    experiences: allExps.filter((e) => expIds.includes(e.id)).map((e) => ({ id: e.id, type: e.type, title: e.title, period: e.period, description: e.description, evidence: e.evidence })) as StatementExp[],
    awards: allAwds.filter((a) => awdIds.includes(a.id)).map((a) => ({ id: a.id, date: a.date, org: a.org, content: a.content, level: a.level, grade: a.grade })) as StatementAward[],
  };
  const facts = factsBlock(input);
  if (facts.length > FACTS_MAX) throw new Error("事实素材过大，请精简档案中的长文本字段");

  // 回复场景：把与该导师的最近往来注入上下文
  let thread = "";
  if (scene === "reply" && advisor) {
    const mails = await prisma.advisorMail.findMany({
      where: { advisorId: advisor.id },
      orderBy: { sentAt: "desc" },
      take: 3,
      select: { direction: true, subject: true, body: true, sentAt: true },
    });
    thread = mails
      .reverse()
      .map((m) => `【${m.direction === "in" ? advisor.name : "我"} ${m.sentAt.toISOString().slice(0, 10)}】${m.subject}\n${m.body.slice(0, 1200)}`)
      .join("\n\n");
  }

  const wordLimit = body.wordLimit ?? meta.words;
  const vars = {
    advisor: advisor ? `${advisor.name} ${advisor.title}`.trim() : "",
    target: target ? `${target.school} ${target.majorName || target.majorCode}`.trim() : "",
    student: profileView.name,
    facts,
    thread,
    wordLimit: String(wordLimit),
    intent: body.intent ?? "",
    duration: body.duration ?? "",
    language: body.language ?? "中文",
    role: body.role ?? "任课教师",
    focus: body.focus ?? (scene === "recommend" ? "综合素质" : "综合"),
  };

  const defaultDocTitle = defaultTitle(scene, {
    advisorName: advisor?.name,
    school: target?.school ?? (scene === "taocixin" ? advisor?.school : ""),
    profileName: profileView.name,
  });

  return { scene, meta, vars, profile: profileView, advisor, target, wordLimit, factsText: facts, defaultDocTitle };
}

const FACTS_MAX = 20_000;
