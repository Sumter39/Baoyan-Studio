import { prisma } from "@/lib/prisma";

/** 自动存档设置（AiSetting KV）：enabled 开关、days 保留天数。
 *  扫描本身挂在 GET /api/statement/docs（无后台进程），这里只管读写配置 */
const ENABLED_KEY = "archive:autoEnabled";
const DAYS_KEY = "archive:autoDays";
const DAY_OPTIONS = [3, 7, 14, 30];

export async function GET() {
  const rows = await prisma.aiSetting.findMany({
    where: { key: { in: [ENABLED_KEY, DAYS_KEY] } },
  });
  const valueOf = (k: string) => rows.find((r) => r.key === k)?.value;
  const days = Number(valueOf(DAYS_KEY));
  return Response.json(
    { ok: true, enabled: valueOf(ENABLED_KEY) === "1", days: DAY_OPTIONS.includes(days) ? days : 14 },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function PUT(req: Request) {
  const fd = await req.json().catch(() => null);
  if (!fd) return Response.json({ ok: false, error: "请求体解析失败" }, { status: 400 });
  const patch: { key: string; value: string }[] = [];
  if (fd.enabled !== undefined) patch.push({ key: ENABLED_KEY, value: fd.enabled ? "1" : "0" });
  if (fd.days !== undefined) {
    const days = Number(fd.days);
    if (!DAY_OPTIONS.includes(days)) return Response.json({ ok: false, error: "bad days" }, { status: 400 });
    patch.push({ key: DAYS_KEY, value: String(days) });
  }
  if (!patch.length) return Response.json({ ok: false, error: "没有可保存的字段" }, { status: 400 });
  for (const row of patch) {
    await prisma.aiSetting.upsert({ where: { key: row.key }, update: { value: row.value }, create: row });
  }
  return Response.json({ ok: true });
}
