import { PageHeader } from "@/components/kit";
import { prisma } from "@/lib/prisma";
import { AWARD_GRID } from "@/lib/grids";
import { AwardAddButton, AwardRow } from "@/components/lib-rows";
import { DragRows } from "@/components/drag-rows";

export default async function AwardsPage() {
  const [awards, materials] = await Promise.all([
    prisma.award.findMany({ orderBy: [{ sortOrder: "asc" }, { id: "asc" }] }),
    prisma.material.findMany({
      where: { category: { in: ["论文 · 专利 · 竞赛", "荣誉 · 社会实践"] } },
      distinct: ["category", "group"],
      select: { category: true, group: true },
      orderBy: { id: "asc" },
    }),
  ]);
  const sections = ["论文 · 专利 · 竞赛", "荣誉 · 社会实践"]
    .map((c) => ({
      label: c,
      options: materials.filter((m) => m.category === c).map((m) => `${m.category}/${m.group}`),
    }))
    .filter((sec) => sec.options.length > 0);

  return (
    <div className="min-w-0 space-y-6">
      <PageHeader title="奖励库" />

      <div className="rounded-xl border border-border-subtle bg-white">
        <div className={`grid ${AWARD_GRID} gap-2 rounded-t-[11px] border-b border-border-subtle/60 bg-neutral-50 py-1.5 pl-10 pr-3 text-[11px] text-neutral-500`}>
          <span className="pl-[7px]">时间</span>
          <span className="pl-[9px]">奖励名称</span>
          <span className="pl-[9px]">获奖级别</span>
          <span className="pl-[9px]">奖项等级</span>
          <span className="pl-[9px]">颁奖单位</span>
          <span className="pl-[9px]">材料证据<span className="text-red-500">*</span></span>
          <span />
        </div>
        <DragRows
          kind="award"
          items={awards.map((a) => ({
            id: a.id,
            node: <AwardRow a={a} sections={sections} />,
          }))}
        />
        <div className="border-t border-border-subtle px-1 py-1">
          <AwardAddButton />
        </div>
      </div>

    </div>
  );
}
