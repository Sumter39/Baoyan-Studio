import { prisma } from "@/lib/prisma";
import { defaultTitle, factsBlock, sceneMeta, threadBlock, type StatementAward, type StatementExp, type StatementProfile } from "@/lib/statement";

export const maxDuration = 120;

type GenerateBody = {
  scene?: string;
  advisorId?: number;
  targetId?: number;
  /** 个人陈述/面试介绍：所选的 TargetMajor（学院/专业/学位/方向），目标上下文随它丰富 */
  majorId?: number;
  expIds?: number[];
  awdIds?: number[];
  mailIds?: number[];
  wordLimit?: number;
  duration?: string;
  language?: string;
  role?: string;
  /** 推荐信：推荐人姓名（空 = 落款只写「推荐人」）、职称（空 = 不带职称自称）与申请层次（硕士/直博等） */
  recommender?: string;
  recommenderTitle?: string;
  level?: string;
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
  // 个人陈述/面试介绍/推荐信：所选专业（TargetMajor）让目标上下文落到学院/专业/学位/方向，而不只是校名
  const selMajor =
    (scene === "ps" || scene === "interview" || scene === "recommend") && body.majorId
      ? await prisma.targetMajor.findUnique({ where: { id: body.majorId } })
      : null;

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
  // 荣誉：面试不设勾选卡（讲稿主体讲经历，奖项由 AI 自行取舍），按全集注入；其余场景按勾选过滤
  const awdIds = noMaterials
    ? []
    : scene === "interview"
      ? allAwds.map((a) => a.id)
      : (body.awdIds ?? []).filter((id) => allAwds.some((a) => a.id === id));
  const input = {
    profile: profileView,
    experiences: allExps.filter((e) => expIds.includes(e.id)).map((e) => ({ id: e.id, type: e.type, title: e.title, period: e.period, description: e.description, evidence: e.evidence })) as StatementExp[],
    awards: allAwds.filter((a) => awdIds.includes(a.id)).map((a) => ({ id: a.id, date: a.date, org: a.org, content: a.content, level: a.level, grade: a.grade })) as StatementAward[],
  };
  const facts = factsBlock(input);
  if (facts.length > FACTS_MAX) throw new Error("事实素材过大，请精简档案中的长文本字段");

  // 回复场景：注入用户勾选的往来信（界面上勾选 = 注入范围；空选 = 不注入，模型走 ask_user 澄清）
  let thread = "";
  if (scene === "reply" && advisor) {
    const mailIds = Array.isArray(body.mailIds) ? body.mailIds.filter((n) => Number.isInteger(n)) : [];
    if (mailIds.length) {
      const mails = await prisma.advisorMail.findMany({
        where: { advisorId: advisor.id, id: { in: mailIds } },
        select: { direction: true, subject: true, body: true, sentAt: true },
      });
      thread = threadBlock(mails, advisor.name);
    }
  }

  const wordLimit = body.wordLimit ?? meta.words;
  const vars = {
    advisor: advisor
      ? `${advisor.name} ${advisor.title}${advisor.field ? `（研究方向：${advisor.field}）` : ""}`.trim()
      : "",
    target: target
      ? selMajor && selMajor.targetId === target.id
        ? [
            target.school,
            selMajor.college,
            `${selMajor.majorName || selMajor.majorCode}（${selMajor.degreeType}${selMajor.direction ? ` · ${selMajor.direction}` : ""}）`,
          ]
            .filter(Boolean)
            .join(" ")
        : target.school
      : "",
    student: profileView.name,
    facts,
    thread,
    wordLimit: String(wordLimit),
    duration: body.duration ?? "",
    language: body.language ?? "中文",
    role: (body.role ?? "").trim(),
    recommender: (body.recommender ?? "").trim(),
    recommenderTitle: (body.recommenderTitle ?? "").trim(),
    level: (body.level ?? "").trim(),
  };

  const defaultDocTitle = defaultTitle(scene, {
    advisorName: advisor?.name,
    school: target?.school ?? (scene === "taocixin" ? advisor?.school : ""),
    majorName: selMajor?.majorName || selMajor?.majorCode || undefined,
    recommender: vars.recommender || undefined,
  });

  return { scene, meta, vars, profile: profileView, advisor, target, wordLimit, factsText: facts, defaultDocTitle };
}

const FACTS_MAX = 20_000;
