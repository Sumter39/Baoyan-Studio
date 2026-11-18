import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function PageHeader({
  desc,
  actions,
}: {
  desc?: string;
  actions?: ReactNode;
}) {
  if (!desc && !actions) return null;
  return (
    <div className="flex items-center justify-between gap-4">
      <p className="min-w-0 text-[12px] leading-5 text-neutral-500">{desc}</p>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function Panel({
  title,
  desc,
  action,
  children,
  className,
  bodyClassName,
}: {
  title?: string;
  desc?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={cn("flex flex-col rounded-xl border border-neutral-200 bg-white", className)}>
      {title || action ? (
        <header className="flex items-start justify-between gap-2 px-5 py-4">
          <div className="min-w-0">
            {title ? (
              <h2 className="min-h-7 pt-0.5 text-base font-semibold leading-6 text-[#262626]">{title}</h2>
            ) : null}
            {desc ? <p className="mt-0.5 text-xs leading-4 text-neutral-500">{desc}</p> : null}
          </div>
          {action}
        </header>
      ) : null}
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}
