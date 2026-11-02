import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { deleteGroup } from "@/lib/files";

/** 删除整个文件组（按组内任意行的 id 定位，通常传 source 行） */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const sourceId = Number(body?.sourceId ?? 0);
  if (!sourceId) {
    return NextResponse.json({ ok: false, error: "缺少 sourceId" }, { status: 400 });
  }
  const source = await prisma.material.findFirst({ where: { id: sourceId } });
  if (!source) {
    return NextResponse.json({ ok: false, error: "组不存在" }, { status: 404 });
  }
  try {
    await deleteGroup(source.category, source.group);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "删除失败" },
      { status: 500 },
    );
  }
}
