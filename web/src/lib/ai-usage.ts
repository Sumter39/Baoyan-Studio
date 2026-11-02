/**
 * AI 消耗明细：每次模型调用记一条 AiUsage。
 * 记录失败只打日志，绝不影响主流程。
 */

import type { AiFeature } from "@/lib/ai-features";
import { prisma } from "@/lib/prisma";

export type { AiFeature } from "@/lib/ai-features";
export { AI_FEATURE_COLORS, AI_FEATURE_LABELS, aiFeatureColor } from "@/lib/ai-features";

export async function recordAiUsage(params: {
  feature: AiFeature;
  /** 本次调用实际用的模型 id */
  model: string;
  /** AI SDK 的 usage：{ promptTokens, completionTokens, totalTokens } */
  usage?: { promptTokens?: number; completionTokens?: number; totalTokens?: number } | null;
  durationMs: number;
  meta?: Record<string, unknown>;
}): Promise<void> {
  try {
    await prisma.aiUsage.create({
      data: {
        feature: params.feature,
        model: params.model,
        promptTokens: Math.max(0, Math.round(params.usage?.promptTokens ?? 0)),
        completionTokens: Math.max(0, Math.round(params.usage?.completionTokens ?? 0)),
        totalTokens: Math.max(
          0,
          Math.round(
            params.usage?.totalTokens ??
              (params.usage?.promptTokens ?? 0) + (params.usage?.completionTokens ?? 0),
          ),
        ),
        durationMs: Math.max(0, Math.round(params.durationMs)),
        meta: JSON.stringify(params.meta ?? {}),
      },
    });
  } catch (e) {
    console.error("[ai-usage] 记录消耗失败:", e);
  }
}
