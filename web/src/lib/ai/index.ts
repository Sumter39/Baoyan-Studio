import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { AiFeature } from "@/lib/ai/features";
import { decryptSecret } from "@/lib/secrets";
import { prisma } from "@/lib/prisma";

/**
 * AI 服务商统一入口（OpenAI 兼容协议）。
 * 服务商（AiProvider：接口地址 + API Key 密文）与模型条目（AiModel）在「模型管理」维护，
 * 功能 → 模型分配存 AiSetting（feature:<key> → AiModel.id）。
 * 必须给功能分配模型才能调用——没有静默的默认兜底（modelForFeature 未分配返回 null）。
 * 每次调用现读配置，保存即生效。密钥只在服务端解密使用，不进客户端日志。
 */

/** 服务商 → OpenAI 兼容客户端（正式调用与连通测试共用同一构造） */
export function clientFor(provider: { baseUrl: string; apiKey: string }) {
  return createOpenAICompatible({
    name: provider.baseUrl.replace(/^https?:\/\/(www\.)?/, "").split(/[./]/)[0] || "provider",
    baseURL: provider.baseUrl,
    apiKey: provider.apiKey,
    includeUsage: true,
  });
}

/** 功能 → 模型实例；未分配返回 null（调用方须给出明确的引导错误） */
export async function modelForFeature(feature: AiFeature) {
  const row = await prisma.aiSetting.findUnique({ where: { key: `feature:${feature}` } });
  const entry = row?.value
    ? await prisma.aiModel.findUnique({
        where: { id: Number(row.value) },
        include: { provider: true },
      })
    : null;
  if (!entry) return null;
  const provider = clientFor({
    baseUrl: entry.provider.baseUrl,
    apiKey: decryptSecret(entry.provider.apiKey),
  });
  return { id: entry.model, model: provider(entry.model) };
}

/** 拉取服务商模型清单（OpenAI 兼容 GET /models），按 id 排序 */
export async function fetchProviderModels(baseUrl: string, apiKey: string): Promise<string[]> {
  const res = await fetch(`${baseUrl.replace(/\/+$/, "")}/models`, {
    headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`模型列表获取失败（HTTP ${res.status}）`);
  const json = (await res.json()) as { data?: { id?: string }[] };
  return (json.data ?? [])
    .map((m) => m.id ?? "")
    .filter(Boolean)
    .sort();
}

/** 密钥脱敏展示：sk-abcd……wxyz */
export function maskKey(key: string): string {
  if (key.length <= 10) return "•".repeat(key.length);
  return `${key.slice(0, 6)}${"•".repeat(6)}${key.slice(-4)}`;
}
