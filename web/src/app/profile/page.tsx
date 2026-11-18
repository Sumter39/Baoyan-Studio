import { connection } from "next/server";
import Link from "next/link";
import { Award, ChevronRight, FileText } from "lucide-react";
import { IconTrophy } from "@/components/icons";
import { prisma } from "@/lib/prisma";
import { ProfileForm } from "@/features/profile/profile-form";

// 页面读本地数据库并按当前时间计算，改为请求时渲染
export const instant = false;

export default async function ProfilePage() {
  // 依赖当前时间与本地数据库：按请求渲染，避免构建期预渲染出快照
  await connection();
  const profile = await prisma.profile.findFirst();
  const [experiences, awards] = await Promise.all([
    prisma.experience.findMany({ orderBy: [{ sortOrder: "asc" }, { id: "asc" }] }),
    prisma.award.findMany({ orderBy: [{ sortOrder: "asc" }, { id: "asc" }] }),
  ]);

  /** 汇总统计：value 计数后按固定顺序输出「国家级 2 · 省级 1」式的分布摘要 */
  const dist = (values: string[], order: string[]) => {
    const counts = new Map<string, number>();
    for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
    const keys = order.filter((k) => counts.get(k));
    const rest = [...counts.keys()].filter((k) => !order.includes(k));
    return [...keys, ...rest].map((k) => `${k || "未填"} ${counts.get(k)}`).join(" · ");
  };

  // 奖项按获奖级别汇总；经历按类型汇总 —— 只呈现聚合结果，不含具体条目文字
  const stats = [
    {
      label: "奖项",
      count: awards.length,
      icon: Award,
      href: "/awards",
      summary: dist(awards.map((a) => a.level), ["国家级", "国际级", "省级", "校级"]),
    },
    {
      label: "经历",
      count: experiences.length,
      icon: FileText,
      href: "/experience",
      summary: dist(experiences.map((e) => e.type), ["科研", "项目", "竞赛", "社活"]),
    },
  ];

  return (
    <div className="mx-auto flex w-full max-w-screen-lg flex-col gap-8">
      <ProfileForm
        profile={{
          name: profile?.name ?? "",
          gender: profile?.gender ?? "",
          ethnicity: profile?.ethnicity ?? "",
          birthDate: profile?.birthDate ?? "",
          hometown: profile?.hometown ?? "",
          politicalStatus: profile?.politicalStatus ?? "",
          phone: profile?.phone ?? "",
          email: profile?.email ?? "",
          school: profile?.school ?? "",
          college: profile?.college ?? "",
          major: profile?.major ?? "",
          degree: profile?.degree ?? "",
          enrollYear: profile?.enrollYear ?? "",
          graduationYear: profile?.graduationYear ?? "",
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
          archiveRegion: profile?.archiveRegion ?? "",
          archiveUnit: profile?.archiveUnit ?? "",
          archiveUnitAddress: profile?.archiveUnitAddress ?? "",
          archiveUnitZip: profile?.archiveUnitZip ?? "",
          householdRegion: profile?.householdRegion ?? "",
          householdAddress: profile?.householdAddress ?? "",
          mailingAddress: profile?.mailingAddress ?? "",
          mailingAddressZip: profile?.mailingAddressZip ?? "",
          family: profile?.family ?? "[]",
          studyWork: profile?.studyWork ?? "[]",
        }}
      />

      {/* 荣誉速览：只读汇总统计（数量与分布），不含具体条目内容，点击跳转对应库 */}
      <section id="honors" className="scroll-mt-24">
        <h2 className="mb-3 flex items-center gap-2 px-1 text-[15px] font-semibold text-content-emphasis">
          <IconTrophy className="size-4 text-neutral-600" />
          荣誉速览
        </h2>
        <div className="divide-y divide-border-subtle rounded-xl border border-border-subtle bg-white">
          {stats.map(({ label, count, icon: Icon, href, summary }) => (
            <Link
              key={label}
              href={href}
              className="group flex items-center justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-neutral-50"
            >
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border-subtle text-neutral-700">
                  <Icon size={15} strokeWidth={1.7} />
                </div>
                <div className="min-w-0">
                  <p className="text-[13px] font-medium text-content-emphasis">
                    {label}
                  </p>
                  <p className="truncate text-xs text-neutral-500">
                    {summary || "暂无记录"}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span className="rounded-md bg-neutral-100 px-2 py-0.5 text-xs font-semibold tabular-nums text-neutral-700">
                  {count}
                </span>
                <ChevronRight
                  size={14}
                  className="text-neutral-300 transition-colors group-hover:text-neutral-500"
                />
              </div>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
