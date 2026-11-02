import { NextResponse } from "next/server";
import { decryptSecret } from "@/lib/mail-crypto";
import { fetchProviderModels } from "@/lib/ai";
import { prisma } from "@/lib/prisma";

/** 服务商模型清单（OpenAI 兼容 /models 代理）：模型抽屉的下拉数据源。POST { providerId } */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { providerId?: number } | null;
  const providerId = Number(body?.providerId);
  if (!Number.isInteger(providerId) || providerId <= 0) {
    return NextResponse.json({ ok: false, error: "要选服务商" }, { status: 400 });
  }
  const provider = await prisma.aiProvider.findUnique({ where: { id: providerId } });
  if (!provider) {
    return NextResponse.json({ ok: false, error: "服务商不存在" }, { status: 404 });
  }
  try {
    const models = await fetchProviderModels(
      provider.baseUrl,
      provider.apiKey ? decryptSecret(provider.apiKey) : "",
    );
    return NextResponse.json({ ok: true, models });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "请求失败" },
      { status: 502 },
    );
  }
}
