import { PageHeader } from "@/components/kit";
import { prisma } from "@/lib/prisma";
import { StatementEditor } from "./editor";

export default async function StatementPage() {
  const [experiences, targets, profile] = await Promise.all([
    prisma.experience.findMany({ orderBy: { id: "asc" } }),
    prisma.target.findMany({ orderBy: { id: "asc" } }),
    prisma.profile.findFirst(),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader title="AI 文书" desc="选院系、勾经历，一键出稿；同一份经历可以出多版不同侧重点" />

      <StatementEditor
        experiences={experiences.map((e) => ({
          id: e.id,
          type: e.type,
          title: e.title,
          period: e.period,
          description: e.description,
        }))}
        targets={targets.map((t) => ({
          id: t.id,
          school: t.school,
          majorName: t.majorName,
          majorCode: t.majorCode,
        }))}
        profile={{
          name: profile?.name ?? "",
          school: profile?.school ?? "",
          major: profile?.major ?? "",
          gpa: profile?.gpa ?? "",
          rank: profile?.rank ?? "",
          rankTotal: profile?.rankTotal ?? "",
          cet6: profile?.cet6 ?? "",
        }}
      />
    </div>
  );
}
