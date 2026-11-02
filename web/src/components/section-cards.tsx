import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export type StatItem = {
  label: string;
  value: ReactNode;
  delta?: string;
  tone?: "up" | "down" | "neutral";
  hint: string;
};

const TONE = {
  up: "bg-emerald-50 text-emerald-700",
  down: "bg-amber-50 text-amber-700",
  neutral: "bg-[#f4f4f5] text-[#737373]",
};

export function SectionCards({ items }: { items: StatItem[] }) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {items.map((s) => (
        <Card key={s.label} className="gap-0 rounded-lg border-[#e7e7e7] py-4 shadow-none">
          <div className="flex items-center justify-between px-4">
            <span className="text-[12px] text-muted-foreground">{s.label}</span>
            {s.delta ? (
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-[10.5px] font-medium tabular-nums",
                  TONE[s.tone ?? "neutral"]
                )}
              >
                {s.delta}
              </span>
            ) : null}
          </div>
          <div className="mt-2 px-4 text-[26px] font-semibold leading-none tracking-tight tabular-nums">
            {s.value}
          </div>
          <div className="mt-2 px-4 text-[11px] text-muted-foreground">{s.hint}</div>
        </Card>
      ))}
    </div>
  );
}
