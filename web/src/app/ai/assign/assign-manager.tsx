"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "@/lib/toast";
import { Dropdown } from "@/components/ui/dropdown";
import { AI_FEATURE_COLORS, AI_FEATURE_LABELS } from "@/lib/ai-features";

/** 连通测试不参与指派（模型测试不计入 token 统计） */
const ASSIGNABLE = Object.entries(AI_FEATURE_LABELS).filter(([k]) => k !== "test");

type Provider = { id: number; name: string; baseUrl: string };
type Entry = { id: number; model: string; providerId: number };

const UNASSIGNED = "";
const INPUT =
  "h-9 w-full rounded-lg border border-border-subtle bg-white px-2.5 text-[13px] text-content-default outline-none transition-colors placeholder:text-neutral-300 focus:border-neutral-400";

/**
 * 模型指派：每个 AI 功能各挑一条模型——行内两级下拉（先选服务商，再选该服务商下的模型），
 * 模型下拉用完整 id 区分。指派即时生效；未指派的功能调用时会收到「未分配模型」的引导错误。
 */
export function AssignManager() {
  const [loading, setLoading] = useState(true);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [assignment, setAssignment] = useState<Record<string, number | null>>({});

  const load = async () => {
    const res = await fetch("/api/ai/model-registry")
      .then((r) => r.json())
      .catch(() => ({ ok: false }));
    if (res.ok) {
      setProviders(res.providers);
      setEntries(res.entries);
      setAssignment(res.assignment);
    }
    setLoading(false);
  };

  useEffect(() => {
    void load();
  }, []);

  const assign = async (feature: string, id: number | null) => {
    const res = await fetch("/api/ai/model-registry", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ feature, id }),
    })
      .then((r) => r.json())
      .catch(() => ({ ok: false, error: "网络错误" }));
    if (!res.ok) {
      toast.error(res.error ?? "指派失败，请重试");
      return;
    }
    setAssignment((prev) => ({ ...prev, [feature]: id }));
    const label = AI_FEATURE_LABELS[feature];
    toast.success(
      id === null ? `${label} 已取消指派` : `${label} → ${entries.find((e) => e.id === id)?.model ?? ""}`,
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
    <div className="flex w-full flex-col gap-4">
      <div className="divide-y divide-border-subtle rounded-xl border border-border-subtle bg-white">
        {ASSIGNABLE.map(([feature, label]) => (
          <FeatureRow
            key={feature}
            feature={feature}
            label={label}
            providers={providers}
            entries={entries}
            assignedId={assignment[feature] ?? null}
            onAssign={assign}
          />
        ))}
      </div>
    </div>
  );
}

/** 单个功能的指派行：服务商下拉（浏览）+ 模型下拉（指派动作） */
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
  const assignedEntry = assignedId !== null ? entries.find((e) => e.id === assignedId) : null;
  /** 浏览中的服务商：默认落在已指派条目所属的服务商，否则第一个 */
  const [providerSel, setProviderSel] = useState<number | null>(
    assignedEntry?.providerId ?? (providers[0]?.id ?? null),
  );

  const providerModels = useMemo(
    () => entries.filter((e) => e.providerId === providerSel).map((e) => e.model),
    [entries, providerSel],
  );
  /** 模型下拉的值：已指派条目属于当前浏览的服务商时显示它，否则空（等选择） */
  const modelValue =
    assignedEntry && assignedEntry.providerId === providerSel ? assignedEntry.model : UNASSIGNED;

  return (
    <div className="flex items-center gap-4 px-5 py-3">
      <span className="flex w-[110px] shrink-0 items-center gap-2 text-[13px] font-medium text-content-emphasis">
        <span className="size-1.5 rounded-full" style={{ backgroundColor: AI_FEATURE_COLORS[feature] }} />
        {label}
      </span>
      <div className="w-[140px] shrink-0">
        <Dropdown
          value={providerSel === null ? "" : (providers.find((p) => p.id === providerSel)?.name ?? "")}
          placeholder=""
          options={providers.map((p) => p.name)}
          onChange={(v) => {
            const hit = providers.find((p) => p.name === v);
            setProviderSel(hit ? hit.id : null);
          }}
        />
      </div>
      <div className="min-w-0 flex-1">
        <Dropdown
          value={modelValue}
          placeholder=""
          disabled={providerModels.length === 0}
          options={providerModels}
          onChange={(v) => {
            const hit = entries.find((e) => e.providerId === providerSel && e.model === v);
            void onAssign(feature, hit ? hit.id : null);
          }}
        />
      </div>
      {assignedId !== null ? (
        <button
          onClick={() => void onAssign(feature, null)}
          className="shrink-0 rounded px-1.5 py-1 text-[11px] text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-700"
        >
          取消指派
        </button>
      ) : null}
    </div>
  );
}
