import Link from "next/link";
import { notFound } from "next/navigation";
import { getLead } from "@/server/services/leads";
import { StatusChanger } from "./status-changer";
import { ResearchPanel } from "./research-panel";
import { ClientReportPanel } from "./client-report-panel";
import { OutreachPanel } from "./outreach-panel";
import { WebsiteConceptPanel } from "./website-concept-panel";
import { getCalBookingUrl } from "@/server/services/cal-integration";
import { db } from "@/server/db";
import { ProvenanceBadge } from "@/components/provenance-badge";

function formatActivityType(type: string) {
  return type.replaceAll("_", " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
}

export default async function LeadDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const lead = await getLead(id);
  if (!lead) notFound();

  const { company } = lead;
  const calBookingUrl = getCalBookingUrl();
  const meetings = await db.meeting.findMany({ where: { leadId: lead.id }, orderBy: { createdAt: "desc" } });
  const facts = await db.fieldProvenance.findMany({
    where: { entityType: "Contact", entityId: { in: company.contacts.map((c) => c.id) } },
  });
  const factFor = (contactId: string, field: string) =>
    facts.find((f) => f.entityId === contactId && f.field === field) ?? null;

  return (
    <div className="flex flex-col gap-6 p-8 max-w-4xl mx-auto">
      <div>
        <Link href="/leads" className="text-sm text-muted hover:text-foreground">
          ← Leads
        </Link>
        <div className="flex items-center justify-between mt-2">
          <div>
            <h1 className="text-xl font-semibold">{company.name}</h1>
            <p className="text-sm text-muted mt-1">
              {[company.industry, company.location].filter(Boolean).join(" · ") || "No details yet"}
            </p>
          </div>
          <StatusChanger leadId={lead.id} status={lead.status} />
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <div className="rounded-lg border border-border p-4">
          <div className="text-xs text-muted uppercase tracking-wider">Lead score</div>
          <div className="text-lg font-semibold mt-1">{lead.leadScore ?? "—"}</div>
        </div>
        <div className="rounded-lg border border-border p-4">
          <div className="text-xs text-muted uppercase tracking-wider">Website score</div>
          <div className="text-lg font-semibold mt-1">{lead.websiteScore ?? "—"}</div>
        </div>
        <div className="rounded-lg border border-border p-4">
          <div className="text-xs text-muted uppercase tracking-wider">AI opportunity score</div>
          <div className="text-lg font-semibold mt-1">{lead.aiOpportunityScore ?? "—"}</div>
        </div>
        <div className="rounded-lg border border-border p-4">
          <div className="text-xs text-muted uppercase tracking-wider">Website opportunity</div>
          <div className="text-lg font-semibold mt-1">
            {lead.websiteOpportunityTier.charAt(0) + lead.websiteOpportunityTier.slice(1).toLowerCase()}
          </div>
        </div>
      </div>

      <ResearchPanel leadId={lead.id} companyId={company.id} />

      <ClientReportPanel companyId={company.id} />

      <OutreachPanel leadId={lead.id} />

      <WebsiteConceptPanel leadId={lead.id} />

      <div className="rounded-lg border border-border p-4">
        <div className="flex items-center justify-between mb-1">
          <h2 className="text-sm font-medium">Meetings</h2>
          {calBookingUrl && (
            <a
              href={calBookingUrl}
              target="_blank"
              rel="noreferrer"
              className="rounded-md bg-accent text-accent-foreground text-xs font-medium px-3 py-1.5"
            >
              Schedule a meeting
            </a>
          )}
        </div>
        {meetings.length === 0 ? (
          <p className="text-sm text-muted">
            No meetings yet.{calBookingUrl ? "" : " No Cal.com booking link is configured."}
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {meetings.map((m) => (
              <li key={m.id} className="text-sm flex justify-between">
                <span>
                  {m.title} <span className="text-muted">· {m.source === "CAL_COM" ? "Cal.com" : "Manual"}</span>
                </span>
                <span className="text-muted">
                  {m.scheduledFor ? new Date(m.scheduledFor).toLocaleString() : "—"} · {m.status}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="rounded-lg border border-border p-4">
        <h2 className="text-sm font-medium mb-3">Contacts</h2>
        {company.contacts.length === 0 ? (
          <p className="text-sm text-muted">
            No contacts yet. Do not fabricate contact information — add real contacts as they are
            found.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {company.contacts.map((c) => (
              <li key={c.id} className="text-sm flex justify-between gap-4">
                <span>
                  {c.name} {c.jobTitle && <span className="text-muted">· {c.jobTitle}</span>}
                </span>
                <span className="flex flex-col items-end gap-0.5">
                  <span className="text-muted">{c.email ?? "No email on file"}</span>
                  <ProvenanceBadge fact={factFor(c.id, "email")} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="rounded-lg border border-border p-4">
        <h2 className="text-sm font-medium mb-3">Timeline</h2>
        {company.activities.length === 0 ? (
          <p className="text-sm text-muted">No activity yet.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {company.activities.map((a) => (
              <li key={a.id} className="text-sm flex gap-3">
                <span className="text-muted whitespace-nowrap">
                  {new Date(a.createdAt).toLocaleString()}
                </span>
                <span>
                  <span className="text-muted">{formatActivityType(a.type)}:</span> {a.message}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
