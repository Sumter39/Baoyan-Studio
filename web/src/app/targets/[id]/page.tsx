import { connection } from "next/server";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { TargetDetail } from "@/components/target-detail";

export const instant = false;

export default async function TargetDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  // 读本地数据库、依赖「今天」计算：按请求渲染
  await connection();
  const { id } = await params;
  const targetId = Number(id);
  if (!targetId) notFound();

  const t = await prisma.target.findUnique({
    where: { id: targetId },
    include: {
      majors: { orderBy: [{ sortOrder: "asc" }, { id: "asc" }] },
      files: { orderBy: [{ sortOrder: "asc" }, { id: "asc" }] },
    },
  });
  if (!t) notFound();

  return (
    <div className="mx-auto w-full max-w-screen-lg">
      <TargetDetail
        target={{
          id: t.id,
          school: t.school,
          channel: t.channel || "预推免",
          link: t.link,
        }}
        majors={t.majors.map((m) => ({
          id: m.id,
          college: m.college,
          majorName: m.majorName,
          majorCode: m.majorCode,
          degreeType: m.degreeType || "待确认",
          direction: m.direction,
          noticeUrl: m.noticeUrl,
          status: m.status || "正在报名中",
          applyAt: m.applyAt,
        }))}
        files={t.files.map((f) => ({
          id: f.id,
          majorId: f.majorId ?? 0,
          docKey: f.docKey,
          name: f.name,
          ext: f.ext,
          size: f.size,
          storedPath: f.storedPath,
        }))}
      />
    </div>
  );
}
