import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { FOLDERS } from "@/lib/folders";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export function RequiredFolders({ counts }: { counts: Record<string, number> }) {
  const required = FOLDERS.filter((f) => f.required);
  const ready = required.filter((f) => (counts[f.key] ?? 0) > 0).length;

  return (
    <Card className="gap-0 overflow-hidden rounded-lg border-[#e7e7e7] py-0 shadow-none">
      <div className="flex items-center justify-between border-b border-[#f0f0f0] px-4 py-3">
        <div>
          <div className="text-[13px] font-medium">必填材料</div>
          <div className="mt-0.5 text-[11.5px] text-muted-foreground">
            {ready}/{required.length} 已备 · 按现有归档目录分组
          </div>
        </div>
        <Link
          href="/materials"
          className="flex items-center gap-1 text-[11.5px] text-muted-foreground transition-colors hover:text-[#171717]"
        >
          材料库 <ArrowRight size={12} />
        </Link>
      </div>

      <div className="grid grid-cols-2 divide-x divide-[#f5f5f5]">
        {required.map((f) => {
          const n = counts[f.key] ?? 0;
          return (
            <Link
              key={f.key}
              href={`/materials/${f.key}`}
              className="flex items-center gap-2 px-4 py-2.5 transition-colors duration-150 ease-out hover:bg-[#fafafa]"
            >
              <span
                className={cn(
                  "size-1.5 shrink-0 rounded-full",
                  n > 0 ? "bg-emerald-500" : "bg-amber-500"
                )}
              />
              <span className="min-w-0 flex-1 truncate text-[12px]">{f.name}</span>
              <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
                {n > 0 ? n : "待传"}
              </span>
            </Link>
          );
        })}
      </div>
    </Card>
  );
}
