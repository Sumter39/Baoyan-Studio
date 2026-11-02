import { generateText } from "ai";
import { NextResponse } from "next/server";
import { decryptSecret } from "@/lib/mail-crypto";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { prisma } from "@/lib/prisma";

/** 模型级连通测试：POST { entryId } → 对该模型发一条最小请求（不计入 token 统计） */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { entryId?: number } | null;
  const entryId = Number(body?.entryId);
  if (!Number.isInteger(entryId)) {
    return NextResponse.json({ ok: false, error: "bad entryId" }, { status: 400 });
  }
  const entry = await prisma.aiModel.findUnique({
    where: { id: entryId },
    include: { provider: true },
  });
  if (!entry) {
    return NextResponse.json({ ok: false, error: "模型不存在" }, { status: 404 });
  }
  const provider = entry.provider;
  const client = createOpenAICompatible({
    name: "siliconflow",
    baseURL: provider.baseUrl,
    apiKey: provider.apiKey ? decryptSecret(provider.apiKey) : "",
  });
  const start = Date.now();
  try {
    const { usage, finishReason } = await generateText({
      model: client(entry.model),
      prompt: "回复两个字：正常",
      maxOutputTokens: 512,
    });
    return NextResponse.json({
      ok: true,
      model: entry.model,
      latencyMs: Date.now() - start,
      tokens: usage.totalTokens,
      finishReason,
    });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "请求失败" },
      { status: 502 },
    );
  }
}
