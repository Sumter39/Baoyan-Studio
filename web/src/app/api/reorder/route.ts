import { prisma } from "@/lib/prisma";

/** 经历库 / 奖励库 / 院校卡片 / 院校附件 / 服务商分组的拖拽排序：POST { kind, ids: number[] }（按新顺序的行 id） */
const TABLES: Record<
  string,
  {
    count: (ids: number[]) => Promise<number>;
    update: (id: number, sortOrder: number) => Promise<unknown>;
  }
> = {
  experience: {
    count: (ids) => prisma.experience.count({ where: { id: { in: ids } } }),
    update: (id, sortOrder) => prisma.experience.update({ where: { id }, data: { sortOrder } }),
  },
  award: {
    count: (ids) => prisma.award.count({ where: { id: { in: ids } } }),
    update: (id, sortOrder) => prisma.award.update({ where: { id }, data: { sortOrder } }),
  },
  target: {
    count: (ids) => prisma.target.count({ where: { id: { in: ids } } }),
    update: (id, sortOrder) => prisma.target.update({ where: { id }, data: { sortOrder } }),
  },
  targetFile: {
    count: (ids) => prisma.targetFile.count({ where: { id: { in: ids } } }),
    update: (id, sortOrder) => prisma.targetFile.update({ where: { id }, data: { sortOrder } }),
  },
  aiProvider: {
    count: (ids) => prisma.aiProvider.count({ where: { id: { in: ids } } }),
    update: (id, sortOrder) => prisma.aiProvider.update({ where: { id }, data: { sortOrder } }),
  },
};

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const kind = String(body?.kind ?? "");
  const ids: number[] = Array.isArray(body?.ids) ? body.ids.map(Number) : [];
  if (!ids.length || ids.some((n) => !Number.isInteger(n))) {
    return Response.json({ ok: false, error: "bad payload" }, { status: 400 });
  }

  const table = TABLES[kind];
  // 未知 kind 与「id 不在目标表」一样按条目不存在拒绝，防止串表写
  if (!table) {
    return Response.json({ ok: false, error: "条目不存在" }, { status: 404 });
  }
  const count = await table.count(ids);
  if (count !== ids.length) {
    return Response.json({ ok: false, error: "条目不存在" }, { status: 404 });
  }

  for (let i = 0; i < ids.length; i++) {
    await table.update(ids[i], i);
  }
  return Response.json({ ok: true });
}
