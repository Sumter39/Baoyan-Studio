import { connection } from "next/server";
import { Lock, ScrollText } from "lucide-react";
import { AI_PROMPTS, buildSystemPrompt, buildToolSection } from "@/lib/ai-prompts";
import { resolveTools } from "@/lib/ai-tools";
import { PromptsView, type PromptViewData } from "@/features/ai/prompts-view";

export const instant = false;

/** statement-* 组装出真实下发的 system 全文（含动态工具段），其余只展示模板 */
async function promptText(id: string, template: string): Promise<string> {
  if (!id.startsWith("statement-")) return template;
  const tools = await resolveTools(id);
  const scene = id.slice("statement-".length);
  return buildSystemPrompt(template, {}, scene, {
    toolBlock: buildToolSection(Object.keys(tools)),
  });
}

export default async function AiPromptsPage() {
  await connection();

  const prompts: PromptViewData[] = await Promise.all(
    AI_PROMPTS.map(async (p) => ({ id: p.id, group: p.group, short: p.short, full: await promptText(p.id, p.template) })),
  );

  return (
    <div className="mx-auto flex w-full max-w-screen-lg flex-col gap-8">
      {/* 只读展示：statement-* 为组装后的完整 system 全文（与生成路由共用同一份组装层），单一事实源在 lib/ai-prompts.ts */}
      <section>
        <h2 className="mb-3 flex items-center gap-2 px-1 text-[15px] font-semibold text-content-emphasis">
          <ScrollText size={15} strokeWidth={1.7} className="text-neutral-600" />
          提示词
          <span className="flex items-center gap-1 rounded bg-neutral-100 px-1.5 py-0.5 text-[10.5px] font-medium leading-none text-neutral-500">
            <Lock size={9} strokeWidth={2.2} />
            只读
          </span>
        </h2>
        <PromptsView prompts={prompts} />
      </section>
    </div>
  );
}
