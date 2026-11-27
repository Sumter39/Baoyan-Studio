"use client";

import { useState } from "react";
import {
  ChevronRight,
  FileText,
  ListChecks,
  Loader2,
  Mail,
  MessageSquare,
  Presentation,
  RotateCcw,
  ScanText,
  type LucideIcon,
} from "lucide-react";
import { Dropdown } from "@/components/ui/dropdown";
import { Tip } from "@/components/ui/tooltip";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";
import { AI_FEATURE_COLORS, AI_FEATURE_GROUPS, AI_FEATURE_LABELS } from "@/lib/ai/features";
import { toast } from "@/lib/toast";
import { useAiRegistry, type Entry, type Provider } from "@/features/ai/use-registry";

export const FEATURE_ICONS: Record<string, LucideIcon> = {
  "advisor-analyze": Mail,
  "writer-doc": FileText,
  "course-chat": MessageSquare,
  "course-review": Presentation,
  "course-quiz": ListChecks,
  "vision-transcribe": ScanText,
};

/** 按功能逐行指派：服务商切换只筛选候选模型，选中模型或取消指派才真正写库。 */
export function AssignManager() {
  const { loading, providers, entries, assignment, setAssignment } = useAiRegistry();
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(AI_FEATURE_GROUPS.map((group) => [group.name, true])),
  );

  const assign = async (feature: string, id: number | null) => {
    const res = await fetch("/api/ai/model-registry", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ feature, id }),
    })
      .then((response) => response.json())
      .catch(() => ({ ok: false, error: "网络错误" }));
    if (!res.ok) {
      toast.error(res.error ?? "指派失败，请重试");
      return;
    }
    setAssignment((previous) => ({ ...previous, [feature]: id }));
    const label = AI_FEATURE_LABELS[feature];
    toast.success(
      id === null ? `${label} 已取消指派` : `${label} → ${entries.find((entry) => entry.id === id)?.model ?? ""}`,
    );
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-20 text-[13px] text-neutral-400">
        <Loader2 size={14} className="animate-spin" /> 加载中…
      </div>
    );
  }

  return (
    <div className="flex w-full flex-col gap-3">
      {AI_FEATURE_GROUPS.map((group) => {
        const open = !!openGroups[group.name];
        return (
          <section
            key={group.name}
            className="relative rounded-2xl border border-neutral-200/90 bg-white shadow-[0_1px_2px_rgba(16,24,40,0.025)]"
          >
            <Collapsible
              open={open}
              onOpenChange={(next) => setOpenGroups((previous) => ({ ...previous, [group.name]: next }))}
            >
              <CollapsibleTrigger className="group flex h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-t-2xl px-4 text-left text-[14px] font-semibold text-content-emphasis transition-colors duration-300 hover:bg-neutral-50/70 sm:px-5">
                <span className="min-w-0 flex-1 truncate">{group.name}</span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="text-[11px] font-normal text-neutral-400">{group.features.length}</span>
                  <ChevronRight
                    className={cn(
                      "size-3.5 text-neutral-400 transition-transform duration-300",
                      open && "rotate-90",
                    )}
                  />
                </span>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <div className="divide-y divide-border-subtle border-t border-border-subtle">
                  {group.features.map((feature) => (
                    <FeatureRow
                      key={feature}
                      feature={feature}
                      label={AI_FEATURE_LABELS[feature]}
                      providers={providers}
                      entries={entries}
                      assignedId={assignment[feature] ?? null}
                      onAssign={assign}
                    />
                  ))}
                </div>
              </CollapsibleContent>
            </Collapsible>
          </section>
        );
      })}

      {!providers.length ? (
        <div className="rounded-xl border border-dashed border-border-subtle bg-white px-5 py-10 text-center text-[13px] text-neutral-500">
          先到模型管理添加服务商和模型，再为功能指派。
        </div>
      ) : null}
    </div>
  );
}

function FeatureRow({
  feature,
  label,
  providers,
  entries,
  assignedId,
  onAssign,
}: {
  feature: string;
  label: string;
  providers: Provider[];
  entries: Entry[];
  assignedId: number | null;
  onAssign: (feature: string, id: number | null) => Promise<void>;
}) {
  const Icon = FEATURE_ICONS[feature];
  const color = AI_FEATURE_COLORS[feature] ?? "#737373";
  const assignedEntry = assignedId !== null ? entries.find((entry) => entry.id === assignedId) : null;
  const [providerSel, setProviderSel] = useState<number | null>(
    assignedEntry?.providerId ?? (providers[0]?.id ?? null),
  );
  const providerModels = entries
    .filter((entry) => entry.providerId === providerSel)
    .map((entry) => entry.model);
  const modelValue =
    assignedEntry && assignedEntry.providerId === providerSel ? assignedEntry.model : "";

  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-3 px-4 py-4 transition-colors duration-300 hover:bg-neutral-50/70 last:rounded-b-2xl sm:grid-cols-[172px_minmax(0,1fr)_auto] sm:px-5">
      <div className="col-span-2 flex min-w-0 items-center gap-3 sm:col-span-1">
        <span
          className="flex size-9 shrink-0 items-center justify-center rounded-[10px]"
          style={{ backgroundColor: `${color}14`, color }}
        >
          <Icon size={16} strokeWidth={1.9} />
        </span>
        <span className="min-w-0 truncate text-[13px] font-medium text-content-emphasis">{label}</span>
      </div>

      <div className="col-span-2 grid min-w-0 grid-cols-[110px_minmax(0,1fr)_32px] gap-2 sm:col-span-1 sm:grid-cols-[150px_minmax(0,1fr)_32px] sm:items-center">
        <Dropdown
          value={providerSel === null ? "" : (providers.find((provider) => provider.id === providerSel)?.name ?? "")}
          placeholder="选择服务商"
          disabled={!providers.length}
          options={providers.map((provider) => provider.name)}
          onChange={(value) => {
            const hit = providers.find((provider) => provider.name === value);
            setProviderSel(hit ? hit.id : null);
          }}
        />
        <Dropdown
          value={modelValue}
          placeholder="选择模型"
          disabled={!providerModels.length}
          options={providerModels}
          onChange={(value) => {
            const hit = entries.find((entry) => entry.providerId === providerSel && entry.model === value);
            void onAssign(feature, hit ? hit.id : null);
          }}
        />
        <div className="flex min-h-8 items-center justify-end">
          {assignedId !== null ? (
            <Tip label="取消指派">
              <button
                type="button"
                aria-label={`取消${label}指派`}
                onClick={() => void onAssign(feature, null)}
                className="flex size-8 translate-x-[9px] cursor-pointer items-center justify-center rounded-md text-neutral-400 transition-colors duration-300 hover:bg-red-50 hover:text-red-600 sm:translate-x-[21px]"
              >
                <RotateCcw size={14} strokeWidth={2} />
              </button>
            </Tip>
          ) : null}
        </div>
      </div>
    </div>
  );
}
