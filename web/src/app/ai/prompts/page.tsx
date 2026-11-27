import { connection } from "next/server";
import {
  AI_PROMPTS,
  COURSE_CHAT_ATTACHMENT_RULES,
  STATEMENT_ATTACHMENT_RULES,
  buildSystemPrompt,
  buildToolSection,
  renderAiPrompt,
} from "@/lib/ai/prompts";
import { resolveTools } from "@/lib/ai/tools";
import { PromptsView, type PromptViewData } from "@/features/ai/prompts-view";

export const instant = false;

/** writer-* 展示含文档附件时的完整 system；课程助教同样展示可选附件规则，其余保留完整模板变量 */
async function promptText(id: string, template: string): Promise<string> {
  if (id.startsWith("writer-")) {
    const tools = await resolveTools(id);
    const scene = id.slice("writer-".length);
    return buildSystemPrompt(template, {}, scene, {
      toolBlock: buildToolSection([...Object.keys(tools), "read_attachment", "ask_user", "write_doc"]),
    }) + STATEMENT_ATTACHMENT_RULES;
  }
  const text = renderAiPrompt(id);
  return id === "course-chat-system" ? text + COURSE_CHAT_ATTACHMENT_RULES : text;
}

export default async function AiPromptsPage() {
  await connection();

  const prompts: PromptViewData[] = await Promise.all(
    AI_PROMPTS.map(async (p) => ({ id: p.id, feature: p.feature, short: p.short, full: await promptText(p.id, p.template) })),
  );

  return <PromptsView prompts={prompts} />;
}
