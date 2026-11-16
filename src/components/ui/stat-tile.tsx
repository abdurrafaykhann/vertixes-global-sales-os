import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

const BASE = "flex flex-col gap-2 rounded-lg border border-border bg-surface-raised p-4";

/**
 * A headline number. With `href` it links to where the number came from; without it,
 * it is a plain read-only metric (e.g. a score on a detail page).
 */
export function StatTile({
  label,
  value,
  href,
  hint,
}: {
  label: string;
  value: number | string;
  href?: string;
  hint?: string;
}) {
  const body = (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted">{label}</span>
        {href && (
          <ArrowUpRight
            className="h-3.5 w-3.5 text-muted opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
            aria-hidden
          />
        )}
      </div>
      <span className="text-[28px] font-semibold leading-none tracking-tight tabular-nums">{value}</span>
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </>
  );

  if (!href) return <div className={BASE}>{body}</div>;
  return (
    <Link href={href} className={`group ${BASE} transition-colors hover:border-border-strong`}>
      {body}
    </Link>
  );
}
