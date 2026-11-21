import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { PageShell } from "@/components/dashboard/page-shell";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { StatTile } from "@/components/ui/stat-tile";
import { db } from "@/server/db";
import type { Audience } from "@/lib/validation/outreach-campaigns";
import { EXCLUSION_TEXT, previewAudience } from "@/server/services/outreach-campaigns/audience";
import { campaignSentToday } from "@/server/services/outreach-campaigns/gate-facts";
import { getKillSwitch } from "@/server/services/outreach-campaigns/kill-switch";
import { DAY_NAMES, STATUS_LABEL, STATUS_TONE } from "@/server/services/outreach-campaigns/labels";
import { listReviewQueue } from "@/server/services/outreach-campaigns/review";
import { getOutreachCampaign, unapprovedTemplateSteps } from "@/server/services/outreach-campaigns/service";
import type { BuilderValues } from "../builder-defaults";
import { CampaignBuilder } from "../campaign-builder";
import { ApproveTemplateButton, CampaignControls } from "../campaign-controls";
import { KillSwitchPanel } from "../kill-switch-panel";
import { ReviewQueue } from "../review-queue";

export const dynamic = "force-dynamic";

const MODE_LABEL = { REVIEW_EACH: "Review each message", PRE_APPROVED_TEMPLATE: "Pre-approved wording" } as const;

export default async function OutreachCampaignDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const campaign = await getOutreachCampaign(id);
  if (!campaign) notFound();

  const audience = campaign.audience as Audience;
  const [preview, kill, review, discovery, sentToday, awaitingFirst, firstSent, followUpsSent] = await Promise.all([
    previewAudience(audience, { excludeCampaignId: id }),
    getKillSwitch(),
    listReviewQueue(id),
    db.campaign.findMany({ select: { id: true, name: true }, orderBy: { createdAt: "desc" } }),
    campaignSentToday(id, campaign.timezone),
    db.outreach.count({ where: { campaignId: id, status: "PENDING_APPROVAL" } }),
    db.outreach.count({ where: { campaignId: id, status: "SENT" } }),
    db.followUp.count({ where: { campaignId: id, status: "SENT" } }),
  ]);
  const unapproved = new Set(unapprovedTemplateSteps(campaign.steps));
  const editable = campaign.status === "DRAFT" || campaign.status === "PAUSED";

  const excludedByReason = new Map<string, number>();
  for (const e of preview.excluded) excludedByReason.set(e.reason, (excludedByReason.get(e.reason) ?? 0) + 1);

  const initial: BuilderValues = {
    name: campaign.name,
    minLeadScore: audience.minLeadScore != null ? String(audience.minLeadScore) : "",
    leadCampaignId: audience.leadCampaignId ?? "",
    timezone: campaign.timezone,
    sendDays: campaign.sendDays,
    windowStartHour: campaign.windowStartHour,
    windowEndHour: campaign.windowEndHour,
    dailyCap: campaign.dailyCap,
    steps: campaign.steps.map((s) => ({
      stepIndex: s.stepIndex,
      dayOffset: s.dayOffset,
      approvalMode: s.approvalMode,
      subjectTemplate: s.subjectTemplate ?? "",
      bodyTemplate: s.bodyTemplate ?? "",
    })),
  };

  return (
    <PageShell
      title={campaign.name}
      description={`${campaign.sendDays.map((d) => DAY_NAMES[d]).join(", ")} · ${campaign.windowStartHour}:00-${campaign.windowEndHour}:00 ${campaign.timezone} · up to ${campaign.dailyCap} a day`}
      actions={<CampaignControls campaignId={campaign.id} status={campaign.status} />}
    >
      <Link href="/outreach/campaigns" className="-mt-3 inline-flex w-fit items-center gap-1 text-[13px] text-muted hover:text-foreground">
        <ChevronLeft className="h-3.5 w-3.5" aria-hidden />
        Outreach campaigns
      </Link>

      <KillSwitchPanel on={kill.on} reason={kill.reason} at={kill.at} />

      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={STATUS_TONE[campaign.status]}>{STATUS_LABEL[campaign.status]}</Badge>
        {campaign.pauseReason && <span className="text-[13px] text-muted">Paused: {campaign.pauseReason}</span>}
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="First emails awaiting approval" value={awaitingFirst} />
        <StatTile label="First emails sent" value={firstSent} />
        <StatTile label="Follow-ups sent" value={followUpsSent} />
        <StatTile label="Sent today" value={`${sentToday} / ${campaign.dailyCap}`} />
      </div>

      <Card>
        <CardHeader title="Review queue" description="Follow-ups drafted ahead of time. Each one only sends after you approve that exact text." />
        {review.length === 0 ? (
          <EmptyState title="Nothing to review" description="Follow-up drafts appear here about a day before they are due." />
        ) : (
          <ReviewQueue
            items={review.map((f) => ({
              id: f.id,
              companyName: f.outreach.company.name,
              to: f.outreach.contact?.email ?? null,
              step: f.sequenceStep,
              subject: f.subject ?? "",
              body: f.body ?? "",
              scheduledFor: f.scheduledFor.toISOString(),
            }))}
          />
        )}
      </Card>

      <Card>
        <CardHeader title="Sequence" />
        <ol className="divide-y divide-border">
          {campaign.steps.map((s) => (
            <li key={s.id} className="flex flex-wrap items-start justify-between gap-3 px-5 py-3.5 text-sm">
              <div className="min-w-0">
                <div className="font-medium">
                  {s.stepIndex === 0 ? "First email" : `Follow-up ${s.stepIndex}`} <span className="font-normal text-muted">· day {s.dayOffset}</span>
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[13px] text-muted">
                  {s.stepIndex === 0 ? "Written per company, always reviewed" : MODE_LABEL[s.approvalMode]}
                  {s.approvalMode === "PRE_APPROVED_TEMPLATE" &&
                    (unapproved.has(s.stepIndex) ? <Badge tone="warning">Wording not approved</Badge> : <Badge tone="success">Wording approved</Badge>)}
                </div>
                {s.approvalMode === "PRE_APPROVED_TEMPLATE" && (
                  <div className="mt-2 rounded-md bg-surface px-3 py-2 text-[13px]">
                    <p className="font-medium">{s.subjectTemplate}</p>
                    <p className="mt-1 whitespace-pre-wrap text-muted">{s.bodyTemplate}</p>
                  </div>
                )}
              </div>
              {s.approvalMode === "PRE_APPROVED_TEMPLATE" && unapproved.has(s.stepIndex) && <ApproveTemplateButton campaignId={campaign.id} stepIndex={s.stepIndex} />}
            </li>
          ))}
        </ol>
      </Card>

      <Card>
        <CardHeader
          title="Audience"
          description={`${preview.eligible.length} can be emailed${preview.truncated ? " (first 500 leads examined)" : ""}. Everyone else is left out, and here's why.`}
        />
        <div className="grid gap-6 px-5 py-4 md:grid-cols-2">
          <div>
            <h3 className="mb-2 text-[13px] font-medium">Will be emailed</h3>
            {preview.eligible.length === 0 ? (
              <p className="text-[13px] text-muted">No one yet. Research leads and add contact details to grow this list.</p>
            ) : (
              <ul className="flex flex-col gap-1 text-[13px]">
                {preview.eligible.slice(0, 15).map((m) => (
                  <li key={m.leadId} className="flex justify-between gap-3">
                    <span className="truncate">{m.companyName}</span>
                    <span className="truncate text-muted">{m.email}</span>
                  </li>
                ))}
                {preview.eligible.length > 15 && <li className="text-muted">…and {preview.eligible.length - 15} more</li>}
              </ul>
            )}
          </div>
          <div>
            <h3 className="mb-2 text-[13px] font-medium">Left out</h3>
            {excludedByReason.size === 0 ? (
              <p className="text-[13px] text-muted">No one was excluded.</p>
            ) : (
              <ul className="flex flex-col gap-1 text-[13px]">
                {[...excludedByReason].map(([reason, n]) => (
                  <li key={reason} className="flex justify-between gap-3">
                    <span>{EXCLUSION_TEXT[reason as keyof typeof EXCLUSION_TEXT]}</span>
                    <span className="tabular-nums text-muted">{n}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </Card>

      {editable ? (
        <section aria-label="Edit campaign" className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold">Edit campaign</h2>
          <CampaignBuilder campaignId={campaign.id} initial={initial} discoveryCampaigns={discovery} />
        </section>
      ) : (
        <p className="text-[13px] text-muted">{campaign.status === "ACTIVE" ? "Pause the campaign to edit it." : "This campaign has ended and can't be edited."}</p>
      )}
    </PageShell>
  );
}
