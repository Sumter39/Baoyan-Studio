import { generateText } from "ai";
import { NextResponse } from "next/server";
import { decryptSecret } from "@/lib/secrets";
import { clientFor } from "@/lib/ai";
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
  const client = clientFor({
    baseUrl: entry.provider.baseUrl,
    apiKey: decryptSecret(entry.provider.apiKey),
  });
  const start = Date.now();
  try {
    const { usage } = await generateText({
      model: client(entry.model),
      prompt: "回复两个字：正常",
      maxOutputTokens: 512,
    });
    const raw = usage.raw as
      | {
          prompt_tokens?: unknown;
          completion_tokens?: unknown;
          total_tokens?: unknown;
          completion_tokens_details?: { reasoning_tokens?: unknown };
        }
      | undefined;
    const count = (value: unknown) =>
      typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
    const inputTokens = Math.max(count(usage.inputTokens), count(raw?.prompt_tokens));
    const outputTokens = Math.max(count(usage.outputTokens), count(raw?.completion_tokens));
    const totalTokens = Math.max(
      count(usage.totalTokens),
      count(raw?.total_tokens),
      inputTokens + outputTokens,
    );
    const reasoningTokens = Math.max(
      count(usage.outputTokenDetails.reasoningTokens),
      count(raw?.completion_tokens_details?.reasoning_tokens),
    );
    return NextResponse.json({
      ok: true,
      latencyMs: Date.now() - start,
      inputTokens,
      outputTokens,
      reasoningTokens,
      tokens: totalTokens,
    });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "请求失败" },
      { status: 502 },
    );
  }
}
