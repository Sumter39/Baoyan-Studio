import type { ReactNode } from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";

export function PageHeader({
  title,
  desc,
  actions,
}: {
  title?: string;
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

export function Metric({
  label,
  value,
  hint,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
}) {
  return (
    <div className="rounded-xl border border-neutral-200 bg-white px-5 py-4">
      <div className="text-xs leading-4 text-neutral-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold leading-8 tabular-nums text-[#171717]">{value}</div>
      {hint ? <div className="mt-0.5 text-xs leading-4 text-neutral-500">{hint}</div> : null}
    </div>
  );
}

export function TableHead({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center gap-3 border-b border-neutral-200 bg-neutral-50 px-5 py-2 text-[12px] leading-4 text-neutral-500">
      {children}
    </div>
  );
}

export function LinkArrow({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="text-[12px] leading-4 text-neutral-500 transition-colors hover:text-neutral-900"
    >
      {children}
    </Link>
  );
}
