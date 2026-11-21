import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/server/auth";
import { PageShell } from "@/components/dashboard/page-shell";
import { buttonClasses } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Select } from "@/components/ui/input";
import { auditFacets, listAudit } from "@/server/services/admin/audit-log";

export const dynamic = "force-dynamic";

const day = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00Z`) : undefined);
const stamp = (d: Date) => `${new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", dateStyle: "medium", timeStyle: "medium" }).format(d)} UTC`;

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ action?: string; entityType?: string; from?: string; to?: string; cursor?: string }> }) {
  const session = await auth();
  if (session?.user?.role !== "ADMIN") redirect("/overview");
  const sp = await searchParams;
  const from = day(sp.from);
  const lastDay = day(sp.to);
  const to = lastDay ? new Date(lastDay.getTime() + 86_400_000) : undefined; // the end date is inclusive
  const [{ rows, nextCursor }, facets] = await Promise.all([
    listAudit({ action: sp.action || undefined, entityType: sp.entityType || undefined, from, to }, sp.cursor ?? null),
    auditFacets(),
  ]);
  const keep = new URLSearchParams(Object.entries({ action: sp.action, entityType: sp.entityType, from: sp.from, to: sp.to }).filter((e): e is [string, string] => Boolean(e[1])));

  return (
    <PageShell title="Audit log" description="Every approval, send and administrative change, newest first. Entries record who did what and to which record, never passwords or message contents. Times are UTC.">
      <form className="flex flex-wrap items-end gap-3" action="/admin/audit">
        <label className="flex flex-col gap-1 text-[13px] text-muted">Action contains<Input name="action" defaultValue={sp.action ?? ""} list="audit-actions" className="w-48" /></label>
        <datalist id="audit-actions">{facets.actions.map((a) => <option key={a} value={a} />)}</datalist>
        <label className="flex flex-col gap-1 text-[13px] text-muted">
          Record type
          <Select name="entityType" defaultValue={sp.entityType ?? ""} className="w-44">
            <option value="">All</option>
            {facets.entityTypes.map((t) => <option key={t} value={t}>{t}</option>)}
          </Select>
        </label>
        <label className="flex flex-col gap-1 text-[13px] text-muted">From<Input type="date" name="from" defaultValue={sp.from ?? ""} /></label>
        <label className="flex flex-col gap-1 text-[13px] text-muted">To<Input type="date" name="to" defaultValue={sp.to ?? ""} /></label>
        <button type="submit" className={buttonClasses("secondary")}>Filter</button>
      </form>
      <Card>
        <CardHeader title="Entries" description={rows.length === 0 ? undefined : `Showing ${rows.length}${nextCursor ? " (more below)" : ""}.`} />
        {rows.length === 0 ? (
          <EmptyState title="No entries match" description="Widen the dates or clear the filters." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="bg-surface text-xs text-muted">
                <tr>
                  <th scope="col" className="px-5 py-2 font-medium">When</th>
                  <th scope="col" className="px-5 py-2 font-medium">Who</th>
                  <th scope="col" className="px-5 py-2 font-medium">Action</th>
                  <th scope="col" className="px-5 py-2 font-medium">Record</th>
                  <th scope="col" className="px-5 py-2 font-medium">Details</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const after = (r.after ?? {}) as Record<string, unknown>;
                  const { actor, ...detail } = after;
                  return (
                    <tr key={r.id} className="border-t border-border align-top">
                      <td className="whitespace-nowrap px-5 py-2 tabular-nums text-muted">{stamp(r.createdAt)}</td>
                      <td className="px-5 py-2">{r.user?.name ?? (actor === "SYSTEM" ? "The system" : actor === "AI" ? "AI" : "Unknown")}</td>
                      <th scope="row" className="px-5 py-2 font-mono text-[13px] font-medium">{r.action}</th>
                      <td className="px-5 py-2 text-muted">{r.entityType} <span className="font-mono text-xs">{r.entityId.slice(0, 12)}</span></td>
                      <td className="max-w-xs break-words px-5 py-2 font-mono text-xs text-muted">{Object.keys(detail).length ? JSON.stringify(detail) : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {nextCursor && (
          <div className="border-t border-border px-5 py-3">
            <Link href={`/admin/audit?${new URLSearchParams({ ...Object.fromEntries(keep), cursor: nextCursor }).toString()}`} className={buttonClasses("secondary", "sm")}>Older entries</Link>
          </div>
        )}
      </Card>
    </PageShell>
  );
}
