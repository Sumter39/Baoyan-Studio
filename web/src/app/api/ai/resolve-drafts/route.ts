import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

/** 待确认草稿列表（含导师现状，供确认面板做 diff 与编辑预填） */
export async function GET() {
  const drafts = await prisma.advisorAiDraft.findMany({
    where: { status: "pending" },
    include: { advisor: true },
    orderBy: { createdAt: "desc" },
  });
  return NextResponse.json({
    ok: true,
    drafts: drafts.map((d) => ({
      id: d.id,
      advisorId: d.advisorId,
      name: d.advisor.name,
      school: d.advisor.school,
      college: d.advisor.college,
      mailCount: JSON.parse(d.mailIds).length,
      current: {
        title: d.advisor.title,
        field: d.advisor.field,
        recruiting: d.advisor.recruiting,
        stage: d.advisor.stage,
      },
      changes: JSON.parse(d.changes),
      note: d.note,
      createdAt: d.createdAt.toISOString(),
    })),
  });
}

type ApplyItem = {
  id: number;
  /** 编辑后的字段新值（key ∈ title/field/recruiting/stage），只提交要改的 */
  changes?: Record<string, string>;
  /** 编辑后的 AI 备注：覆盖写入导师备注（不是追加） */
  note?: string;
};

/** 批量处理：apply = 确认保存（可编辑后），dismiss = 忽略 */
export async function POST(req: Request) {
  const body = (await req.json()) as { apply?: ApplyItem[]; dismiss?: number[] };

  if (body.dismiss?.length) {
    await prisma.advisorAiDraft.updateMany({
      where: { id: { in: body.dismiss }, status: "pending" },
      data: { status: "dismissed" },
    });
  }

  let applied = 0;
  for (const item of body.apply ?? []) {
    const draft = await prisma.advisorAiDraft.findFirst({
      where: { id: item.id, status: "pending" },
    });
    if (!draft) continue;

    const data: Record<string, string> = {};
    for (const [key, value] of Object.entries(item.changes ?? {})) {
      if (["title", "field", "recruiting", "stage"].includes(key) && value.trim()) {
        data[key] = value.trim();
      }
    }
    const note = (item.note ?? "").trim();
    if (note) {
      // AI 备注：整块覆盖旧备注，过时 / 冲突的旧行随之去掉
      data.note = note;
    }
    if (Object.keys(data).length) {
      await prisma.advisor.update({ where: { id: draft.advisorId }, data });
    }
    await prisma.advisorAiDraft.update({
      where: { id: draft.id },
      data: { status: "applied" },
    });
    applied += 1;
  }

  return NextResponse.json({ ok: true, applied, dismissed: body.dismiss?.length ?? 0 });
}
