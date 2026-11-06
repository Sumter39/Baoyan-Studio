import { connection } from "next/server";
import { PageHeader } from "@/components/kit";
import { prisma } from "@/lib/prisma";
import { EXP_GRID } from "@/lib/grids";
import { ExperienceAddButton, ExperienceRow } from "@/components/lib-rows";
import { DragRows } from "@/components/drag-rows";

// 页面读本地数据库并按当前时间计算，改为请求时渲染
export const instant = false;

export default async function ExperiencePage() {
  // 依赖当前时间与本地数据库：按请求渲染，避免构建期预渲染出快照
  await connection();
  const [experiences, awards] = await Promise.all([
    prisma.experience.findMany({ orderBy: [{ sortOrder: "asc" }, { id: "asc" }] }),
    prisma.award.findMany({ orderBy: { id: "asc" } }),
  ]);

  return (
    <div className="min-w-0 space-y-6">
      <PageHeader title="经历库" />

      <div className="rounded-xl border border-border-subtle bg-white">
        <div className={`grid ${EXP_GRID} gap-2 rounded-t-[11px] border-b border-border-subtle/60 bg-neutral-50 py-1.5 pl-10 pr-3 text-[11px] text-neutral-500`}>
          <span className="pl-[9px]">类型</span>
          <span className="pl-[9px]">名称</span>
          <span className="pl-[7px]">时间</span>
          <span className="pl-[9px]">说明</span>
          <span className="pl-[9px]">对应奖励</span>
          <span />
        </div>
        <DragRows
          kind="experience"
          items={experiences.map((e) => ({
            id: e.id,
            node: (
              <ExperienceRow
                e={{
                  id: e.id,
                  type: e.type,
                  title: e.title,
                  period: e.period,
                  description: e.description,
                  evidence: e.evidence,
                }}
                awards={awards}
              />
            ),
          }))}
        />
        <div className="border-t border-border-subtle px-1 py-1">
          <ExperienceAddButton />
        </div>
      </div>
    </div>
  );
}
