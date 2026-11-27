import { NextResponse } from "next/server";

import { prisma } from "@/lib/prisma";

/** 全量键值（value 为空串的键不返回，语义等同已删除） */
export async function GET() {
  const rows = await prisma.appSetting.findMany();
  const settings: Record<string, string> = {};
  for (const r of rows) if (r.value !== "") settings[r.key] = r.value;
  return NextResponse.json({ ok: true, settings });
}

/** upsert 单键；value 空串 = 删除 */
export async function PUT(req: Request) {
  const body = (await req.json()) as { key?: unknown; value?: unknown };
  const key = typeof body.key === "string" ? body.key : "";
  const value = typeof body.value === "string" ? body.value : null;
  if (!key || value === null) return NextResponse.json({ ok: false }, { status: 400 });
  if (value === "") {
    await prisma.appSetting.deleteMany({ where: { key } });
  } else {
    await prisma.appSetting.upsert({ where: { key }, update: { value }, create: { key, value } });
  }
  return NextResponse.json({ ok: true });
}
