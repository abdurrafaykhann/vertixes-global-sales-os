import { redirect } from "next/navigation";
import { auth } from "@/server/auth";
import { db } from "@/server/db";
import { PageShell } from "@/components/dashboard/page-shell";
import { buttonClasses } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { EraseButton } from "./erase-button";

export const dynamic = "force-dynamic";

export default async function DataRequestsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const session = await auth();
  if (session?.user?.role !== "ADMIN") redirect("/overview");
  const q = (await searchParams).q?.trim() ?? "";
  const companies = q
    ? await db.company.findMany({ where: { OR: [{ name: { contains: q, mode: "insensitive" } }, { domain: { contains: q, mode: "insensitive" } }, { contacts: { some: { email: { contains: q, mode: "insensitive" } } } }] }, select: { id: true, name: true, domain: true, _count: { select: { contacts: true, leads: true } } }, orderBy: { name: "asc" }, take: 25 })
    : [];

  return (
    <PageShell title="Data requests" description="Handle a request from a company or person to see or remove what you hold about them. Find the company by name, website or any contact's email address.">
      <form action="/admin/data" className="flex items-end gap-3">
        <label className="flex flex-col gap-1 text-[13px] text-muted">
          Company name, website or contact email
          <Input name="q" defaultValue={q} className="w-80" />
        </label>
        <button type="submit" className={buttonClasses("secondary")}>Search</button>
      </form>
      <Card>
        <CardHeader title="Export or erase" description="Export gives you everything held, as a file. Erase permanently removes the company, its people, leads, notes, emails and conversations, but keeps each contact address on the do-not-contact list so they are never emailed again. Erasure can't reach backups or emails already delivered, and can't be undone." />
        {!q ? (
          <EmptyState title="Search for a company" description="Results appear here." />
        ) : companies.length === 0 ? (
          <EmptyState title="Nothing found" description="Try the company's website or a contact's email address." />
        ) : (
          <ul className="divide-y divide-border">
            {companies.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <div>
                  <p className="font-medium">{c.name}</p>
                  <p className="text-xs text-muted">{c.domain ?? "No website"} · {c._count.contacts} contact{c._count.contacts === 1 ? "" : "s"} · {c._count.leads} lead{c._count.leads === 1 ? "" : "s"}</p>
                </div>
                <div className="flex items-center gap-2">
                  <a href={`/api/admin/companies/${c.id}/export`} className={buttonClasses("secondary", "sm")}>Export</a>
                  <EraseButton id={c.id} name={c.name} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </PageShell>
  );
}
