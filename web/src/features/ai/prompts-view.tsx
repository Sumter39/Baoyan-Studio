"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { AI_FEATURE_GROUPS, AI_FEATURE_LABELS, type AiFeature } from "@/lib/ai/features";
import { cn } from "@/lib/utils";
import { OverflowTip } from "@/components/ui/overflow-tip";

export type PromptViewData = {
  id: string;
  feature: AiFeature;
  short: string;
  full: string;
};

function InlineText({ text }: { text: string }) {
  return text.split(/(\{\w+\})/g).map((part, index) =>
    /^\{\w+\}$/.test(part) ? (
      <span
        key={index}
        className="rounded-md bg-blue-50 px-1.5 py-0.5 font-mono text-[12.5px] text-blue-700"
      >
        {part}
      </span>
    ) : (
      part
    ),
  );
}

/** 按行区分段标题、列表与正文，保留原始提示词文本 */
function Prose({ text }: { text: string }) {
  const lines = text.split("\n");
  return (
    <div className="w-full px-4 pb-10 pt-5 text-[14px] leading-[1.85] text-neutral-700 selection:bg-blue-100 sm:px-6 sm:pt-6 [overflow-wrap:anywhere]">
      {lines.map((line, index) => {
        if (!line.trim()) return <div key={index} aria-hidden className="h-2" />;
        const section = /^【.+】/.test(line);
        const lead = /：$/.test(line) && line.length <= 24;
        const bullet = /^[-•]\s/.test(line);
        const numbered = /^\d+[.、)]\s/.test(line);
        return (
          <div
            key={index}
            className={cn(
              "whitespace-pre-wrap",
              section && "mt-5 border-l-2 border-neutral-200 pl-3 text-[13px] font-semibold leading-6 text-content-emphasis",
              lead && "mb-1 mt-4 text-[14px] font-semibold text-content-emphasis",
              bullet && "pl-4 -indent-4 text-neutral-600",
              numbered && "pl-5 -indent-5 leading-[1.85]",
              index === 0 && "mt-0",
            )}
          >
            <InlineText text={line} />
          </div>
        );
      })}
    </div>
  );
}

function PromptBody({ text }: { text: string }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [showFade, setShowFade] = useState(false);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        setShowFade(el.scrollHeight - el.clientHeight - el.scrollTop > 8);
      });
    };
    const observer = new ResizeObserver(update);
    observer.observe(el);
    update();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [text]);

  return (
    <div className="relative min-w-0 flex-1">
      <div
        ref={scrollRef}
        onScroll={() => {
          const el = scrollRef.current;
          if (el) setShowFade(el.scrollHeight - el.clientHeight - el.scrollTop > 8);
        }}
        className="max-h-[560px] overflow-y-auto"
      >
        <Prose text={text} />
      </div>
      {showFade ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-white via-white/70 to-transparent" />
      ) : null}
    </div>
  );
}

type PromptSection = { kind: "section"; name: string; feature: AiFeature; items: PromptViewData[] };
type PromptGroup = { name: string; count: number; nodes: PromptSection[] };

/** 二级节点直接取模型指派的功能注册表，确保两页名称与归属始终一致。 */
function buildPromptGroups(prompts: PromptViewData[]): PromptGroup[] {
  return AI_FEATURE_GROUPS.map((group) => ({
    name: group.name,
    count: group.features.reduce((count, feature) => count + prompts.filter((prompt) => prompt.feature === feature).length, 0),
    nodes: group.features.map((feature) => ({
      kind: "section",
      name: AI_FEATURE_LABELS[feature],
      feature,
      items: prompts.filter((prompt) => prompt.feature === feature),
    })),
  }));
}

const featureGroupName = (feature?: AiFeature) =>
  feature ? AI_FEATURE_GROUPS.find((group) => group.features.includes(feature))?.name ?? "" : "";

/** 多级折叠索引：一级板块 → 二级功能组 → 提示词；正文保持独立阅读区。 */
export function PromptsView({ prompts }: { prompts: PromptViewData[] }) {
  const groups = useMemo(() => buildPromptGroups(prompts), [prompts]);
  const [selId, setSelId] = useState(prompts[0]?.id ?? "");
  const cur = prompts.find((prompt) => prompt.id === selId) ?? prompts[0];
  const curGroup = featureGroupName(cur?.feature);
  const curSection = cur ? AI_FEATURE_LABELS[cur.feature] : null;
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(groups.map((group) => [group.name, group.name === curGroup])),
  );
  const [openSections, setOpenSections] = useState<Record<string, boolean>>(() =>
    cur ? { [cur.feature]: true } : {},
  );

  const selectPrompt = (prompt: PromptViewData) => {
    setSelId(prompt.id);
    const groupName = featureGroupName(prompt.feature);
    setOpenGroups((previous) => ({ ...previous, [groupName]: true }));
    setOpenSections((previous) => ({ ...previous, [prompt.feature]: true }));
  };

  return (
    <div className="flex flex-col overflow-hidden rounded-2xl border border-neutral-200/90 bg-white shadow-[0_1px_2px_rgba(16,24,40,0.025)] lg:flex-row">
      <aside
        aria-label="提示词索引"
        className="max-h-[300px] w-full shrink-0 overflow-y-auto border-b border-border-subtle bg-white p-3 lg:max-h-[640px] lg:w-[248px] lg:border-r lg:border-b-0"
      >
        {groups.map((group) => {
          const groupOpen = !!openGroups[group.name];
          return (
            <Collapsible
              key={group.name}
              open={groupOpen}
              onOpenChange={(open) => setOpenGroups((previous) => ({ ...previous, [group.name]: open }))}
            >
              <CollapsibleTrigger className="group flex h-9 w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2 text-left text-[14px] font-semibold text-content-emphasis transition-colors hover:bg-neutral-50">
                <span className="min-w-0 flex-1 truncate">{group.name}</span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="text-[11px] font-normal text-neutral-400">{group.count}</span>
                  <ChevronRight
                    className={cn(
                      "size-3.5 shrink-0 text-neutral-400 transition-transform duration-200",
                      groupOpen && "rotate-90",
                    )}
                  />
                </span>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <div className="pb-1">
                  {group.nodes.map((node) => (
                    <Collapsible
                      key={node.feature}
                      open={!!openSections[node.feature]}
                      onOpenChange={(open) =>
                        setOpenSections((previous) => ({
                          ...previous,
                          [node.feature]: open,
                        }))
                      }
                    >
                      <CollapsibleTrigger className="ml-3 flex h-8 w-[calc(100%-12px)] cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 text-left text-[12.5px] font-semibold text-content-emphasis transition-colors hover:bg-neutral-50">
                        <span className="min-w-0 flex-1 truncate">{node.name}</span>
                        <ChevronRight
                          className={cn(
                            "size-3 shrink-0 text-neutral-400 transition-transform duration-200",
                            openSections[node.feature] && "rotate-90",
                          )}
                        />
                      </CollapsibleTrigger>
                      <CollapsibleContent>
                        <div className="ml-5 border-l border-border-subtle pl-2">
                          {node.items.map((prompt) => (
                            <PromptIndexButton
                              key={prompt.id}
                              prompt={prompt}
                              selected={prompt.id === cur.id}
                              onSelect={selectPrompt}
                            />
                          ))}
                        </div>
                      </CollapsibleContent>
                    </Collapsible>
                  ))}
                </div>
              </CollapsibleContent>
            </Collapsible>
          );
        })}
      </aside>
      <main aria-label="提示词正文" className="flex min-w-0 flex-1 flex-col">
        <div className="flex min-h-[72px] items-center border-b border-border-subtle bg-white px-4 py-3 sm:px-6">
          <div className="min-w-0">
            <div className="mb-1 flex items-center gap-1 text-[11px] leading-4 text-neutral-400">
              <span className="truncate">{curGroup}</span>
              {curSection ? (
                <>
                  <ChevronRight size={10} className="shrink-0" />
                  <span className="truncate">{curSection}</span>
                </>
              ) : null}
            </div>
            <OverflowTip label={cur.short} side="top" maxWidth={360} className="py-1.5 text-[17px] leading-6">
              {(ref) => (
                <h3 ref={ref} className="min-w-0 truncate text-[17px] font-semibold leading-6 text-content-emphasis">
                  {cur.short}
                </h3>
              )}
            </OverflowTip>
          </div>
        </div>
        <PromptBody key={cur.id} text={cur.full} />
      </main>
    </div>
  );
}

function PromptIndexButton({
  prompt,
  selected,
  onSelect,
}: {
  prompt: PromptViewData;
  selected: boolean;
  onSelect: (prompt: PromptViewData) => void;
}) {
  return (
    <OverflowTip
      label={prompt.short}
      side="top"
      sideOffset={8}
      maxWidth={280}
      className="py-1.5 text-[13px] leading-5"
    >
      {(ref) => (
        <button
          ref={ref}
          type="button"
          onClick={() => onSelect(prompt)}
          aria-pressed={selected}
          className={cn(
            "block w-full max-w-[224px] truncate rounded-lg px-2.5 py-2 text-left text-[13px] leading-5 font-normal transition-colors hover:bg-blue-50/60",
            selected ? "bg-blue-50 text-blue-700" : "text-neutral-600",
          )}
        >
          {prompt.short}
        </button>
      )}
    </OverflowTip>
  );
}
