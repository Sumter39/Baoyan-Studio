import { connection } from "next/server";
import { Lock, Wrench } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { statementTools, TOOL_META, resolveToolNames } from "@/lib/ai-tools";
import { STATEMENT_SCENES } from "@/lib/statement";
import { cn } from "@/lib/utils";

export const instant = false;

/** 工具列顺序固定为池的声明顺序，矩阵列头用数据源短名 */
const TOOL_IDS = Object.keys(statementTools);

export default async function AiToolsPage() {
  await connection();

  const assignments = await Promise.all(
    STATEMENT_SCENES.map(async (s) => ({
      key: s.key,
      label: s.label,
      ...(await resolveToolNames(`statement-${s.key}`)),
    })),
  );

  return (
    <div className="mx-auto flex w-full max-w-screen-lg flex-col gap-8">
      {/* 只读展示：工具池与场景挂载，单一事实源在 lib/ai-tools.ts（运行时分配在 AiSetting 的 tools:* 行） */}
      <section>
        <h2 className="mb-3 flex items-center gap-2 px-1 text-[15px] font-semibold text-content-emphasis">
          <Wrench size={15} strokeWidth={1.7} className="text-neutral-600" />
          工具箱
          <span className="flex items-center gap-1 rounded bg-neutral-100 px-1.5 py-0.5 text-[10.5px] font-medium leading-none text-neutral-500">
            <Lock size={9} strokeWidth={2.2} />
            只读 × {TOOL_IDS.length} · 写工具未接入
          </span>
        </h2>

        {/* 工具池 */}
        <div className="mb-3 px-1 text-[12px] text-neutral-400">工具池</div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {TOOL_IDS.map((id) => {
            const meta = TOOL_META[id];
            return (
              <div key={id} className="rounded-xl border border-border-subtle bg-white px-4 py-3">
                <div className="flex items-center gap-2">
                  <span className="text-[13.5px] font-semibold text-content-emphasis">{meta.label}</span>
                  <span className="rounded bg-neutral-100 px-1.5 py-0.5 text-[10.5px] leading-none text-neutral-500">
                    {meta.source}
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-neutral-400">{meta.desc}</p>
                <code className="mt-2 inline-block rounded bg-neutral-100 px-1.5 py-0.5 text-[10px] text-neutral-500">{id}</code>
              </div>
            );
          })}
        </div>

        {/* 场景挂载矩阵：行=场景，列=工具；实心=挂载；右侧徽标区分 AiSetting 自定义与种子默认 */}
        <div className="mb-3 mt-8 flex items-center gap-3 px-1 text-[12px] text-neutral-400">
          场景挂载
          <span className="flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-content-emphasis" />
            挂载
          </span>
          <span className="flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-neutral-200" />
            未挂载
          </span>
        </div>
        <div className="overflow-hidden rounded-xl border border-border-subtle bg-white">
          <div
            className="grid items-center border-b border-border-subtle bg-neutral-50/60 px-4 py-2.5 text-[11px] text-neutral-400"
            style={{ gridTemplateColumns: `96px repeat(${TOOL_IDS.length}, 1fr) 64px` }}
          >
            <span>场景</span>
            {TOOL_IDS.map((id) => (
              <span key={id} className="text-center">
                {TOOL_META[id].source}
              </span>
            ))}
            <span className="text-right">来源</span>
          </div>
          {assignments.map((a, i) => (
            <div
              key={a.key}
              className={cn(
                "grid items-center px-4 py-2.5 text-[12.5px]",
                i < assignments.length - 1 && "border-b border-border-subtle",
              )}
              style={{ gridTemplateColumns: `96px repeat(${TOOL_IDS.length}, 1fr) 64px` }}
            >
              <span className="text-content-default">{a.label}</span>
              {TOOL_IDS.map((id) => (
                <span key={id} className="flex justify-center">
                  <span
                    className={cn(
                      "size-2 rounded-full",
                      a.names.includes(id) ? "bg-content-emphasis" : "bg-neutral-200",
                    )}
                  />
                </span>
              ))}
              <span className="text-right">
                <span
                  className={cn(
                    "rounded px-1.5 py-0.5 text-[10.5px] leading-none",
                    a.custom ? "bg-blue-50 text-blue-700" : "bg-neutral-100 text-neutral-500",
                  )}
                >
                  {a.custom ? "自定义" : "默认"}
                </span>
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
