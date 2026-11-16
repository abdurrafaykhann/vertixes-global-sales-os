import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

/** A headline number that links to where it came from. */
export function StatTile({ label, value, href, hint }: { label: string; value: number | string; href: string; hint?: string }) {
  return (
    <Link
      href={href}
      className="group flex flex-col gap-2 rounded-lg border border-border bg-surface-raised p-4 transition-colors hover:border-border-strong"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted">{label}</span>
        <ArrowUpRight className="h-3.5 w-3.5 text-muted opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden />
      </div>
      <span className="text-[28px] font-semibold leading-none tracking-tight tabular-nums">{value}</span>
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </Link>
  );
}
