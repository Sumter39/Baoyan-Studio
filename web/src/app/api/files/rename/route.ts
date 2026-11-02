import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { renameGroup } from "@/lib/files";

/** 组重命名：目录内文件与数据库行一并更名 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const sourceId = Number(body?.sourceId ?? 0);
  const newName = String(body?.name ?? "");
  if (!sourceId || !newName) {
    return NextResponse.json({ ok: false, error: "参数缺失" }, { status: 400 });
  }

  const source = await prisma.material.findFirst({
    where: { id: sourceId, kind: "source" },
  });
  if (!source) {
    return NextResponse.json({ ok: false, error: "源文件不存在" }, { status: 404 });
  }

  try {
    await renameGroup(source.category, source.group, newName);
    return NextResponse.json({ ok: true, name: newName });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "重命名失败" },
      { status: 500 },
    );
  }
}
