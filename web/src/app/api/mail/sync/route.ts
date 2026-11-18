import { prisma } from "@/lib/prisma";
import { syncAccount } from "@/features/advisors/mail-sync";

/** 全量同步所有已绑定账号：POST → { ok, results } */
export async function POST() {
  const accounts = await prisma.mailAccount.findMany({ select: { id: true, email: true } });
  if (!accounts.length) {
    return Response.json({ ok: false, error: "尚未绑定邮箱" }, { status: 400 });
  }

  const results = [];
  for (const acc of accounts) {
    const r = await syncAccount(acc.id);
    const names = r.advisors.length
      ? await prisma.advisor.findMany({
          where: { id: { in: r.advisors.map((a) => a.id) } },
          select: { id: true, name: true },
        })
      : [];
    const nameMap = new Map(names.map((n) => [n.id, n.name]));
    results.push({
      email: acc.email,
      ok: r.ok,
      error: r.error,
      added: r.added,
      advisors: r.advisors.map((a) => ({ id: a.id, name: nameMap.get(a.id) ?? "", added: a.added })),
    });
  }
  return Response.json({ ok: results.every((r) => r.ok), results });
}
