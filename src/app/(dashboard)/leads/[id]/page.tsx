import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarDays, ChevronLeft, ExternalLink } from "lucide-react";
import { getLead } from "@/server/services/leads";
import { StatusChanger } from "./status-changer";
import { ResearchPanel } from "./research-panel";
import { ClientReportPanel } from "./client-report-panel";
import { OutreachPanel } from "./outreach-panel";
import { WebsiteConceptPanel } from "./website-concept-panel";
import { getCalBookingUrl } from "@/server/services/cal-integration";
import { db } from "@/server/db";
import { ProvenanceBadge } from "@/components/provenance-badge";
import { Badge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { StatTile } from "@/components/ui/stat-tile";
import { EnrichButton } from "./enrich-button";
import { auth } from "@/server/auth";
import { formatMoney, listDealsForLead, STAGE_LABEL, timeInStage } from "@/server/services/crm/deals";
import { isOverdue, listNotes, listTasksForLead } from "@/server/services/crm/tasks-notes";
import { DealsPanel, NotesPanel, OwnerSelect, TasksPanel } from "./crm-panels";
import { ScoreBreakdownCard } from "./score-breakdown";
import { parseBreakdown } from "@/server/services/scoring/lead-score";
import { computeCompleteness } from "@/server/services/enrichment/completeness";

function formatActivityType(type: string) {
  return type.replaceAll("_", " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
}

const TIER_LABEL = { NONE: "None", LOW: "Low", MEDIUM: "Medium", HIGH: "High" } as const;

// A busy lead can have hundreds of events; show the latest and fold the rest away.
const TIMELINE_VISIBLE = 15;

function TimelineItem({ activity }: { activity: { type: string; message: string; createdAt: Date } }) {
  return (
    <li className="flex gap-3 text-sm">
      <span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-border-strong" />
      <div className="min-w-0">
        <div>
          <span className="text-muted">{formatActivityType(activity.type)}:</span> {activity.message}
        </div>
        <time dateTime={new Date(activity.createdAt).toISOString()} className="text-xs tabular-nums text-muted">
          {new Date(activity.createdAt).toLocaleString()}
        </time>
      </div>
    </li>
  );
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
  const session = await auth();
  const [crmUsers, crmNotes, crmTasks, crmDeals] = await Promise.all([
    db.user.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    listNotes(lead.id),
    listTasksForLead(lead.id),
    listDealsForLead(lead.id),
  ]);
  const days = (ms: number) => (ms < 3_600_000 ? "<1h" : ms < 172_800_000 ? `${Math.round(ms / 3_600_000)}h` : `${Math.round(ms / 86_400_000)}d`);
  const meetings = await db.meeting.findMany({ where: { leadId: lead.id }, orderBy: { createdAt: "desc" } });
  const facts = await db.fieldProvenance.findMany({
    where: { entityType: "Contact", entityId: { in: company.contacts.map((c) => c.id) } },
  });
  const factFor = (contactId: string, field: string) =>
    facts.find((f) => f.entityId === contactId && f.field === field) ?? null;

  const completeness = computeCompleteness({
    website: company.website,
    industry: company.industry,
    location: company.location,
    description: company.description,
    contacts: company.contacts,
  });

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-6 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-col gap-3">
        <Link href="/leads" className="inline-flex w-fit items-center gap-1 text-[13px] text-muted hover:text-foreground">
          <ChevronLeft className="h-3.5 w-3.5" aria-hidden />
          Leads
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-[22px] font-semibold leading-tight tracking-tight text-balance">{company.name}</h1>
              {company.isDemo && <Badge tone="warning">Demo</Badge>}
            </div>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-muted">
              <span>{[company.industry, company.location].filter(Boolean).join(" · ") || "No details yet"}</span>
              {company.website && (
                <a
                  href={company.website}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="inline-flex items-center gap-1 text-accent hover:underline"
                >
                  {company.domain ?? "Website"}
                  <ExternalLink className="h-3 w-3" aria-hidden />
                </a>
              )}
            </p>
          </div>
          <StatusChanger leadId={lead.id} status={lead.status} />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Lead score" value={lead.leadScore ?? "—"} />
        <StatTile label="Website score" value={lead.websiteScore ?? "—"} />
        <StatTile label="AI opportunity" value={lead.aiOpportunityScore ?? "—"} />
        <StatTile label="Website opportunity" value={TIER_LABEL[lead.websiteOpportunityTier]} />
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-6 lg:col-span-2">
          <ScoreBreakdownCard breakdown={parseBreakdown(lead.scoreBreakdown)} legacyScore={lead.leadScore} />
          <ResearchPanel leadId={lead.id} companyId={company.id} />
          <ClientReportPanel companyId={company.id} />
          <OutreachPanel leadId={lead.id} />
          <WebsiteConceptPanel leadId={lead.id} />
        </div>

        <div className="flex min-w-0 flex-col gap-6">
          <Card>
            <OwnerSelect leadId={lead.id} ownerId={lead.ownerId} users={crmUsers} />
          </Card>
          <DealsPanel
            leadId={lead.id}
            deals={crmDeals.map((d) => ({
              id: d.id,
              name: d.name,
              valueText: formatMoney(d.valueMinor, d.currency),
              stage: d.stage,
              timeline: timeInStage(d.history, new Date())
                .map((t) => `${STAGE_LABEL[t.stage]} ${days(t.ms)}`)
                .join(" · "),
            }))}
          />
          <TasksPanel
            leadId={lead.id}
            meId={session?.user?.id ?? ""}
            users={crmUsers}
            tasks={crmTasks.map((t) => ({ id: t.id, title: t.title, dueAt: t.dueAt?.toISOString() ?? null, doneAt: t.doneAt?.toISOString() ?? null, assigneeName: t.assignee?.name ?? null, overdue: isOverdue(t) }))}
          />
          <NotesPanel leadId={lead.id} notes={crmNotes.map((n) => ({ id: n.id, body: n.body, createdAt: n.createdAt.toISOString(), authorName: n.author?.name ?? null }))} />
          <Card>
            <CardHeader title="Contacts" action={<EnrichButton leadId={lead.id} hasWebsite={Boolean(company.website)} />} />
            <div className="border-b border-border px-5 py-3 text-[13px]">
              <div className="flex items-center justify-between">
                <span className="font-medium">Data completeness</span>
                <span className="tabular-nums text-muted">{completeness.score}%</span>
              </div>
              <div
                role="progressbar"
                aria-label="Data completeness"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={completeness.score}
                className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface"
              >
                <div className="h-full rounded-full bg-accent" style={{ width: `${completeness.score}%` }} />
              </div>
              {completeness.missing.length > 0 && (
                <p className="mt-1.5 text-xs text-muted">Missing: {completeness.missing.join(", ")}</p>
              )}
            </div>
            {company.contacts.length === 0 ? (
              <EmptyState
                title="No contacts yet"
                description="Add real contacts as they're found. Contact details are never guessed or generated."
              />
            ) : (
              <ul className="divide-y divide-border">
                {company.contacts.map((c) => (
                  <li key={c.id} className="flex flex-col gap-1 px-5 py-3.5 text-sm">
                    <div className="font-medium">
                      {c.name}
                      {c.jobTitle && <span className="font-normal text-muted"> · {c.jobTitle}</span>}
                    </div>
                    <div className="break-all text-[13px] text-muted">{c.email ?? "No email on file"}</div>
                    <ProvenanceBadge fact={factFor(c.id, "email")} />
                    {c.email && (
                      <div className="flex flex-wrap gap-1.5">
                        {c.isRoleAccount && <Badge title="A shared mailbox (info@, sales@) rather than a named person">Shared mailbox</Badge>}
                        {c.emailMxStatus === "MX_FOUND" && <Badge tone="success" title="The domain can receive email. This does not confirm the mailbox exists.">Domain accepts email</Badge>}
                        {c.emailMxStatus === "NO_MX" && <Badge tone="danger" title="No mail server found for this domain">Domain can&apos;t receive email</Badge>}
                        {c.emailMxStatus === "INVALID_SYNTAX" && <Badge tone="danger">Invalid address</Badge>}
                      </div>
                    )}
                    {c.phone && (
                      <>
                        <div className="text-[13px] text-muted">{c.phone}</div>
                        <ProvenanceBadge fact={factFor(c.id, "phone")} />
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <CardHeader
              title="Meetings"
              action={
                calBookingUrl ? (
                  <a href={calBookingUrl} target="_blank" rel="noreferrer noopener" className={buttonClasses("secondary", "sm")}>
                    <CalendarDays className="h-3.5 w-3.5" aria-hidden />
                    Schedule
                  </a>
                ) : undefined
              }
            />
            {meetings.length === 0 ? (
              <EmptyState
                title="No meetings yet"
                description={calBookingUrl ? "Booked meetings appear here." : "No Cal.com booking link is configured."}
              />
            ) : (
              <ul className="divide-y divide-border">
                {meetings.map((m) => (
                  <li key={m.id} className="flex flex-col gap-0.5 px-5 py-3.5 text-sm">
                    <span className="font-medium">{m.title}</span>
                    <span className="text-[13px] text-muted">
                      {m.scheduledFor ? new Date(m.scheduledFor).toLocaleString() : "Not scheduled"} · {m.status} ·{" "}
                      {m.source === "CAL_COM" ? "Cal.com" : "Manual"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <CardHeader title="Timeline" />
            {company.activities.length === 0 ? (
              <EmptyState title="No activity yet" description="Actions on this lead will be recorded here." />
            ) : (
              <div className="flex flex-col gap-4 px-5 py-4">
                <ol className="flex flex-col gap-4">
                  {company.activities.slice(0, TIMELINE_VISIBLE).map((a) => (
                    <TimelineItem key={a.id} activity={a} />
                  ))}
                </ol>
                {company.activities.length > TIMELINE_VISIBLE && (
                  <details className="group">
                    <summary className="cursor-pointer text-[13px] font-medium text-accent hover:underline">
                      Show {company.activities.length - TIMELINE_VISIBLE} earlier events
                    </summary>
                    <ol className="mt-4 flex flex-col gap-4">
                      {company.activities.slice(TIMELINE_VISIBLE).map((a) => (
                        <TimelineItem key={a.id} activity={a} />
                      ))}
                    </ol>
                  </details>
                )}
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
