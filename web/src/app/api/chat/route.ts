import { streamText, convertToModelMessages, type UIMessage } from "ai";
import { NextResponse } from "next/server";
import { modelForFeature } from "@/lib/ai";
import { recordAiUsage } from "@/lib/ai-usage";

export const maxDuration = 120;

/**
 * 流式对话端点（AI 对话区用）。
 * 系统提示词在服务端组装；事实注入（档案/经历/奖励）等接入数据库后在同一位置扩展。
 */
export async function POST(req: Request) {
  const mf = await modelForFeature("chat");
  if (!mf) {
    return NextResponse.json(
      { error: "「AI 对话」未分配模型，请到「模型管理 · 功能分配」选择" },
      { status: 400 },
    );
  }
  const { messages }: { messages: UIMessage[] } = await req.json();
  const { id: modelId, model } = mf;
  const start = Date.now();

  const result = streamText({
    model,
    system:
      "你是保研 Studio 的 AI 助手，帮助用户撰写保研相关文书。" +
      "引用任何成绩、奖项、经历数字时，只允许使用系统提示中提供的事实，禁止编造。",
    messages: await convertToModelMessages(messages),
    onFinish: ({ usage }) => {
      void recordAiUsage({
        feature: "chat",
        model: modelId,
        usage,
        durationMs: Date.now() - start,
        meta: { turns: messages.length },
      });
    },
  });

  return result.toUIMessageStreamResponse();
}
