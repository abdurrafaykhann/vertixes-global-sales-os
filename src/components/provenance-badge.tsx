import { describeFact, type FactLike, type FactTone } from "@/lib/provenance-label";

const DOT: Record<FactTone, string> = {
  verified: "bg-emerald-600",
  unverified: "bg-amber-500",
  unavailable: "bg-zinc-400",
  unknown: "bg-zinc-300",
};

/**
 * Shows where a fact came from and how far to trust it. State is carried by the label text
 * as well as the dot colour, so it never depends on colour alone.
 */
export function ProvenanceBadge({ fact }: { fact: FactLike | null }) {
  const { tone, label, href } = describeFact(fact);
  const text = (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted">
      <span aria-hidden className={`inline-block h-1.5 w-1.5 rounded-full ${DOT[tone]}`} />
      {label}
    </span>
  );
  return href ? (
    <a href={href} target="_blank" rel="noreferrer noopener" className="underline-offset-2 hover:underline" title={href}>
      {text}
    </a>
  ) : (
    text
  );
}
