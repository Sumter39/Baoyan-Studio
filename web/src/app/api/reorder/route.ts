import { prisma } from "@/lib/prisma";

/** 经历库 / 奖励库 / 院校卡片 / 院校附件 / 服务商分组的拖拽排序：POST { kind, ids: number[] }（按新顺序的行 id） */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const kind = String(body?.kind ?? "");
  const ids: number[] = Array.isArray(body?.ids) ? body.ids.map(Number) : [];
  if (!ids.length || ids.some((n) => !Number.isInteger(n))) {
    return Response.json({ ok: false, error: "bad payload" }, { status: 400 });
  }

  // 先验证这些 id 确实都属于目标表，防止串表写
  const count =
    kind === "experience"
      ? await prisma.experience.count({ where: { id: { in: ids } } })
      : kind === "award"
        ? await prisma.award.count({ where: { id: { in: ids } } })
        : kind === "target"
          ? await prisma.target.count({ where: { id: { in: ids } } })
          : kind === "targetFile"
            ? await prisma.targetFile.count({ where: { id: { in: ids } } })
            : kind === "aiProvider"
                ? await prisma.aiProvider.count({ where: { id: { in: ids } } })
                : 0;
  if (count !== ids.length) {
    return Response.json({ ok: false, error: "条目不存在" }, { status: 404 });
  }

  for (let i = 0; i < ids.length; i++) {
    if (kind === "experience") {
      await prisma.experience.update({ where: { id: ids[i] }, data: { sortOrder: i } });
    } else if (kind === "award") {
      await prisma.award.update({ where: { id: ids[i] }, data: { sortOrder: i } });
    } else if (kind === "targetFile") {
      await prisma.targetFile.update({ where: { id: ids[i] }, data: { sortOrder: i } });
    } else if (kind === "aiProvider") {
      await prisma.aiProvider.update({ where: { id: ids[i] }, data: { sortOrder: i } });
    } else {
      await prisma.target.update({ where: { id: ids[i] }, data: { sortOrder: i } });
    }
  }
  return Response.json({ ok: true });
}
