import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { PageShell } from "@/components/dashboard/page-shell";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { findDuplicateGroups } from "@/server/services/crm/duplicates";
import { listMergeRecords } from "@/server/services/crm/merge";
import { MergeButton, UndoButton } from "./merge-controls";

export const dynamic = "force-dynamic";

export default async function DuplicatesPage() {
  const [groups, merges] = await Promise.all([findDuplicateGroups(), listMergeRecords()]);
  return (
    <PageShell title="Duplicate companies" description="Companies that share a website domain or the same name. Merging moves every contact, lead, email and note onto the company you keep, and you can undo it.">
      <Link href="/leads" className="-mt-3 inline-flex w-fit items-center gap-1 text-[13px] text-muted hover:text-foreground">
        <ChevronLeft className="h-3.5 w-3.5" aria-hidden />
        Leads
      </Link>

      <Card>
        <CardHeader title="Possible duplicates" description="The oldest company in each group is suggested as the one to keep." />
        {groups.length === 0 ? (
          <EmptyState title="No duplicates found" description="Only exact matches on website domain or company name are shown, so a company is never merged by a loose guess." />
        ) : (
          <ul className="divide-y divide-border">
            {groups.map((g) => {
              const keep = g.companies[0];
              return (
                <li key={g.key} className="flex flex-col gap-3 px-5 py-4">
                  <div className="flex items-center gap-2 text-[13px] text-muted">
                    <Badge tone="neutral">{g.reason === "domain" ? "Same website" : "Same name"}</Badge>
                    <span>{g.key}</span>
                  </div>
                  <ul className="flex flex-col gap-2">
                    {g.companies.map((c, i) => (
                      <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 text-sm">
                        <div className="min-w-0">
                          <span className="font-medium">{c.name}</span>
                          {i === 0 && <Badge tone="success" className="ml-2">Keep</Badge>}
                          {c.isDemo && <Badge tone="warning" className="ml-2">Demo</Badge>}
                          <p className="text-xs text-muted">
                            {c.domain ?? "no website"} · {c.leads} lead{c.leads === 1 ? "" : "s"} · {c.contacts} contact{c.contacts === 1 ? "" : "s"} · added {c.createdAt.toLocaleDateString()}
                          </p>
                        </div>
                        {i > 0 && <MergeButton primaryId={keep.id} primaryName={keep.name} mergedId={c.id} mergedName={c.name} />}
                      </li>
                    ))}
                  </ul>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Card>
        <CardHeader title="Merge history" description="Every merge can be undone while the company it was merged into still exists." />
        {merges.length === 0 ? (
          <EmptyState title="No merges yet" description="Merges you make appear here." />
        ) : (
          <ul className="divide-y divide-border">
            {merges.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm">
                <div>
                  <span className="font-medium">{m.mergedCompanyName}</span> merged <time dateTime={m.mergedAt.toISOString()} className="text-muted">{m.mergedAt.toLocaleString()}</time>
                  {m.undoneAt && <Badge tone="neutral" className="ml-2">Undone</Badge>}
                </div>
                {!m.undoneAt && <UndoButton mergeId={m.id} name={m.mergedCompanyName} />}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </PageShell>
  );
}
