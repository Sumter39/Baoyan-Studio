/**
 * AI 消耗明细：每次模型调用记一条 AiUsage。
 * 记录失败只打日志，绝不影响主流程。
 */

import type { LanguageModelUsage } from "ai";
import type { AiFeature } from "@/lib/ai/features";
import { prisma } from "@/lib/prisma";

export { AI_FEATURE_LABELS, aiFeatureColor } from "@/lib/ai/features";

export async function recordAiUsage(params: {
  feature: AiFeature;
  /** 本次调用实际用的模型 id */
  model: string;
  /** 当前 SDK 字段；保留旧字段兼容。raw 用于服务商仅回报总量的情况。 */
  usage?: (Partial<Pick<LanguageModelUsage, "inputTokens" | "outputTokens" | "totalTokens" | "raw">> & {
    promptTokens?: number;
    completionTokens?: number;
  }) | null;
  durationMs: number;
  meta?: Record<string, unknown>;
}): Promise<void> {
  try {
    const usage = params.usage;
    const count = (n: unknown) => typeof n === "number" && Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0;
    const promptTokens = Math.max(count(usage?.inputTokens), count(usage?.promptTokens), count(usage?.raw?.prompt_tokens));
    const completionTokens = Math.max(count(usage?.outputTokens), count(usage?.completionTokens), count(usage?.raw?.completion_tokens));
    // 兼容 SDK 把 total-only 响应的输入/输出归零；推理与缓存已包含在总输入/输出内，不能再加一次。
    const totalTokens = Math.max(count(usage?.totalTokens), count(usage?.raw?.total_tokens), count(usage?.raw?.totalTokens), promptTokens + completionTokens);
    const usageReported = [usage?.inputTokens, usage?.outputTokens, usage?.promptTokens, usage?.completionTokens, usage?.totalTokens,
      usage?.raw?.prompt_tokens, usage?.raw?.completion_tokens, usage?.raw?.total_tokens, usage?.raw?.totalTokens,
    ].some((n) => typeof n === "number" && Number.isFinite(n) && n >= 0);
    await prisma.aiUsage.create({
      data: {
        feature: params.feature,
        model: params.model,
        promptTokens,
        completionTokens,
        totalTokens,
        durationMs: Math.max(0, Math.round(params.durationMs)),
        meta: JSON.stringify({ ...params.meta, usageReported }),
      },
    });
  } catch (e) {
    console.error("[ai-usage] 记录消耗失败:", e);
  }
}
