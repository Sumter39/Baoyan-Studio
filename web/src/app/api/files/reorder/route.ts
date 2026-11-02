import { reorderGroups } from "@/lib/files";
import { prisma } from "@/lib/prisma";

/** 拖拽排序：POST { category, ids: number[] }（按新顺序排列的各组 source 行 id） */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const category = String(body?.category ?? "");
  const ids: number[] = Array.isArray(body?.ids) ? body.ids.map(Number) : [];
  if (!category || ids.length === 0 || ids.some((n) => !Number.isInteger(n))) {
    return Response.json({ ok: false, error: "bad payload" }, { status: 400 });
  }
  const count = await prisma.material.count({
    where: { category, kind: "source", id: { in: ids } },
  });
  if (count !== ids.length) {
    return Response.json({ ok: false, error: "组不存在" }, { status: 404 });
  }
  await reorderGroups(category, ids);
  return Response.json({ ok: true });
}
