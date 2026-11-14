import { connection } from "next/server";
import { Lock, ScrollText } from "lucide-react";
import { AI_PROMPTS, renderPrompt, FACTS_RULE, WRITING_RULE, CHAT_RULES, SCOPE_RULE, OUTPUT_DISCIPLINE, OUTPUT_FORMAT, layoutRule, buildToolSection } from "@/lib/ai-prompts";
import { resolveTools } from "@/lib/ai-tools";

export const instant = false;

/** 模板里的 {变量} 高亮成 code 片段 */
function TemplateView({ template }: { template: string }) {
  const parts = template.split(/(\{\w+\})/g);
  return (
    <pre className="whitespace-pre-wrap px-5 py-4 font-mono text-[11.5px] leading-5 text-neutral-600">
      {parts.map((part, i) =>
        /^\{\w+\}$/.test(part) ? (
          <code
            key={i}
            className="rounded bg-blue-50 px-1 py-0.5 font-mono text-[11px] text-blue-700"
          >
            {part}
          </code>
        ) : (
          part
        ),
      )}
    </pre>
  );
}

/** 单条提示词的完整展示：statement-* 组装出真实下发的 system 全文（含动态工具段），其余只展示模板 */
async function promptText(id: string, template: string): Promise<string> {
  if (!id.startsWith("statement-")) return renderPrompt(template, {});
  const tools = await resolveTools(id);
  const letterScene = ["taocixin", "reply", "recommend"].some((s) => id === `statement-${s}`);
  return [
    renderPrompt(template, {}),
    FACTS_RULE,
    WRITING_RULE,
    CHAT_RULES,
    SCOPE_RULE,
    OUTPUT_DISCIPLINE,
    OUTPUT_FORMAT,
    layoutRule(letterScene),
    buildToolSection(Object.keys(tools)),
  ]
    .filter(Boolean)
    .join("\n\n");
}

export default async function AiPromptsPage() {
  await connection();

  const prompts = await Promise.all(
    AI_PROMPTS.map(async (p) => ({ ...p, full: await promptText(p.id, p.template) })),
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
            只读 · 完整 system 全文
          </span>
        </h2>
        <div className="flex flex-col gap-3">
          {prompts.map((p) => (
            <div key={p.id} className="overflow-hidden rounded-xl border border-border-subtle bg-white">
              <div className="flex items-start justify-between gap-4 border-b border-border-subtle px-5 py-3.5">
                <div className="min-w-0">
                  <div className="text-lg font-semibold leading-7 text-content-emphasis">{p.title}</div>
                  <div className="mt-0.5 text-xs text-neutral-400">{p.desc}</div>
                </div>
                <code className="shrink-0 rounded bg-neutral-100 px-2 py-1 text-[10.5px] text-neutral-500">
                  {p.id}
                </code>
              </div>
              <TemplateView template={p.full} />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
