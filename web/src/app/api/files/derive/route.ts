import { prisma } from "@/lib/prisma";
import { listJobs, queuePosition, startDerive } from "@/features/materials/derive-jobs";

/** 查询所有生成任务（含排队/进行中/刚完成的）；前端轮询它恢复进度，刷新页面也能接上 */
export async function GET() {
  return Response.json(
    { ok: true, jobs: listJobs() },
    { headers: { "Cache-Control": "no-store" } },
  );
}

/**
 * 发起生成：只负责把任务丢进队列，立刻返回。
 * 真正的转换在服务端后台跑，与该请求的生命周期无关 —— 前端关页面/刷新都不会中断。
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const sourceId = Number(body?.sourceId ?? 0);
  if (!sourceId) {
    return Response.json({ ok: false, error: "缺少 sourceId" }, { status: 400 });
  }

  const source = await prisma.material.findFirst({
    where: { id: sourceId, kind: "source" },
    select: { group: true },
  });
  if (!source) {
    return Response.json({ ok: false, error: "源文件不存在" }, { status: 404 });
  }

  const job = startDerive(sourceId, source.group);
  return Response.json({
    ok: true,
    job,
    queuePosition: queuePosition(sourceId),
  });
}
