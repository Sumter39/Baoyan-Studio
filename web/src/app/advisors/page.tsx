import { connection } from "next/server";
import { AdvisorBoard } from "@/components/advisor-board";
import { prisma } from "@/lib/prisma";
import type { AdvisorRow } from "@/lib/advisors";

export const instant = false;

const pad = (n: number) => String(n).padStart(2, "0");

export default async function AdvisorsPage() {
  // 列表里有「N 天未回」的比较，依赖当天日期，不能预渲染
  await connection();

  const [rows, targets, inbound] = await Promise.all([
    prisma.advisor.findMany({ orderBy: [{ updatedAt: "desc" }, { id: "desc" }] }),
    prisma.target.findMany({
      select: { id: true, school: true },
      orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
    }),
    // 未分析/已分析统计：取全部来信的最小字段，内存里按导师双向计数
    prisma.advisorMail.findMany({
      where: { direction: "in" },
      select: { advisorId: true, aiAnalyzedAt: true },
    }),
  ]);

  const unanalyzedByAdvisor = new Map<number, number>();
  const analyzedByAdvisor = new Map<number, number>();
  for (const m of inbound) {
    if (m.aiAnalyzedAt) {
      analyzedByAdvisor.set(m.advisorId, (analyzedByAdvisor.get(m.advisorId) ?? 0) + 1);
    } else {
      unanalyzedByAdvisor.set(m.advisorId, (unanalyzedByAdvisor.get(m.advisorId) ?? 0) + 1);
    }
  }

  const advisors: AdvisorRow[] = rows.map((a) => ({
    id: a.id,
    school: a.school,
    college: a.college,
    name: a.name,
    title: a.title,
    field: a.field,
    email: a.email,
    homepage: a.homepage,
    recruiting: a.recruiting,
    stage: a.stage,
    rating: a.rating,
    firstAt: a.firstAt,
    lastAt: a.lastAt,
    note: a.note,
    updatedAt: a.updatedAt.toISOString(),
    unanalyzed: unanalyzedByAdvisor.get(a.id) ?? 0,
    analyzed: analyzedByAdvisor.get(a.id) ?? 0,
  }));

  const now = new Date();
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

  return <AdvisorBoard advisors={advisors} today={today} targets={targets} />;
}
