import { auth } from "@/server/auth";
import { PageShell } from "@/components/dashboard/page-shell";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { listSuppressions } from "@/server/services/suppression";
import { AddEntryForm, RemoveEntryButton } from "./suppression-controls";

export const dynamic = "force-dynamic";

const REASON: Record<string, { label: string; tone: BadgeTone }> = {
  UNSUBSCRIBED: { label: "Unsubscribed", tone: "info" },
  BOUNCED_HARD: { label: "Permanent bounce", tone: "warning" },
  COMPLAINT: { label: "Complaint", tone: "danger" },
  MANUAL: { label: "Added by a person", tone: "neutral" },
};
const date = (d: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", dateStyle: "medium" }).format(d);

export default async function SuppressionPage() {
  const [session, entries] = await Promise.all([auth(), listSuppressions()]);
  const isAdmin = session?.user?.role === "ADMIN";

  return (
    <PageShell title="Do-not-contact" description="Addresses and whole domains that must never be emailed. SendGate checks this list on every message. Unsubscribes, permanent bounces and erasure requests are added here automatically.">
      <Card>
        <CardHeader title="Add an address or domain" description="Stopping mail is always safe, so anyone who can work in the app can add an entry." />
        <AddEntryForm />
      </Card>
      <Card>
        <CardHeader title={`On the list (${entries.length})`} description={isAdmin ? "Removing an entry lets that address be emailed again. Do it only if it was added in error, for example a reply misread as an unsubscribe." : "Only an administrator can remove an entry, because removing one lets that address be emailed again."} />
        {entries.length === 0 ? (
          <EmptyState title="Nobody is on the list yet" description="Entries appear when someone unsubscribes, an address bounces permanently, or you add one." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="bg-surface text-xs text-muted">
                <tr>
                  <th scope="col" className="px-5 py-2 font-medium">Address or domain</th>
                  <th scope="col" className="px-5 py-2 font-medium">Why</th>
                  <th scope="col" className="px-5 py-2 font-medium">Source</th>
                  <th scope="col" className="px-5 py-2 font-medium">Added</th>
                  {isAdmin && <th scope="col" className="px-5 py-2 font-medium"><span className="sr-only">Remove</span></th>}
                </tr>
              </thead>
              <tbody>
                {entries.map((e) => {
                  const r = REASON[e.reason] ?? { label: e.reason, tone: "neutral" as BadgeTone };
                  return (
                    <tr key={e.id} className="border-t border-border align-top">
                      <th scope="row" className="px-5 py-2 font-medium">
                        {e.email ?? `Everyone at ${e.domain}`}
                        {e.note && <span className="block text-xs font-normal text-muted">{e.note}</span>}
                      </th>
                      <td className="px-5 py-2"><Badge tone={r.tone}>{r.label}</Badge></td>
                      <td className="px-5 py-2 text-muted">{e.source}</td>
                      <td className="px-5 py-2 tabular-nums text-muted">{date(e.createdAt)}</td>
                      {isAdmin && <td className="px-5 py-2 text-right"><RemoveEntryButton id={e.id} label={e.email ?? e.domain ?? "this entry"} /></td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </PageShell>
  );
}
