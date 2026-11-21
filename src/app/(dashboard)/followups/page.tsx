import { PageShell } from "@/components/dashboard/page-shell";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { db } from "@/server/db";
import { buildAgenda, type AgendaItem } from "@/server/services/outreach-campaigns/agenda";
import { getDefaultSendWindow } from "@/server/services/outreach-campaigns/default-window";
import { getKillSwitch } from "@/server/services/outreach-campaigns/kill-switch";
import { listReviewQueue } from "@/server/services/outreach-campaigns/review";
import { ReviewQueue } from "../outreach/campaigns/review-queue";
import { DefaultWindowForm } from "./default-window-form";
import { FollowUpsTable } from "./followups-table";

export const dynamic = "force-dynamic";

const STATE: Record<AgendaItem["state"], { label: string; tone: BadgeTone }> = {
  "needs-review": { label: "Needs your review", tone: "warning" },
  approved: { label: "Approved", tone: "success" },
  drafting: { label: "Not drafted yet", tone: "neutral" },
  template: { label: "Pre-approved wording", tone: "info" },
};

export default async function FollowUpsPage() {
  const [review, window, kill, scheduled] = await Promise.all([
    listReviewQueue(),
    getDefaultSendWindow(),
    getKillSwitch(),
    db.followUp.findMany({
      where: { status: "SCHEDULED" },
      orderBy: { scheduledFor: "asc" },
      take: 300,
      include: { campaign: { select: { name: true } }, outreach: { select: { company: { select: { name: true } } } } },
    }),
  ]);

  // Which steps use pre-approved wording (no per-message review).
  const stepIds = [...new Set(scheduled.map((f) => f.stepId).filter((s): s is string => Boolean(s)))];
  const steps = await db.sequenceStep.findMany({ where: { id: { in: stepIds } }, select: { id: true, approvalMode: true } });
  const mode = new Map(steps.map((s) => [s.id, s.approvalMode]));

  const items: AgendaItem[] = scheduled.map((f) => ({
    id: f.id,
    scheduledFor: f.scheduledFor,
    companyName: f.outreach.company.name,
    step: f.sequenceStep,
    campaignName: f.campaign?.name ?? null,
    state: f.stepId && mode.get(f.stepId) === "PRE_APPROVED_TEMPLATE" ? "template" : f.reviewStatus === "APPROVED" ? "approved" : f.reviewStatus === "PENDING_REVIEW" ? "needs-review" : "drafting",
  }));
  const agenda = buildAgenda(items, new Date(), window.timezone);

  return (
    <PageShell
      title="Follow-ups"
      description="Follow-ups are drafted ahead of time and only go out after you approve that exact text (or the wording it is filled into). They stop on their own when someone replies, bounces, unsubscribes or books a meeting, and they send only inside the sending window."
    >
      {kill.on && (
        <div role="alert" className="rounded-lg border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger">
          The outbound kill switch is on, so nothing is being drafted or sent. Turn it off on the Outreach campaigns page.
        </div>
      )}

      <Card>
        <CardHeader title="Review queue" description="Drafts waiting for you. Approving does not send: it goes out when it is due, inside the window." />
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
        <CardHeader title="Next 14 days" description={`Times shown in ${window.timezone}.`} />
        {agenda.length === 0 ? (
          <EmptyState title="Nothing scheduled" description="Follow-ups are scheduled when a first email is sent." />
        ) : (
          <ol className="divide-y divide-border">
            {agenda.map((day) => (
              <li key={day.key} className="flex flex-col gap-2 px-5 py-3.5 sm:flex-row sm:gap-6">
                <div className={`w-40 shrink-0 text-sm font-medium ${day.key === "overdue" ? "text-warning" : ""}`}>{day.label}</div>
                <ul className="flex flex-1 flex-col gap-1.5">
                  {day.items.map((i) => (
                    <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                      <span>
                        <span className="font-medium">{i.companyName}</span> <span className="text-muted">· step {i.step}{i.campaignName ? ` · ${i.campaignName}` : ""}</span>
                      </span>
                      <span className="flex items-center gap-2">
                        <time dateTime={i.scheduledFor.toISOString()} className="tabular-nums text-muted">
                          {new Intl.DateTimeFormat("en-GB", { timeZone: window.timezone, hour: "2-digit", minute: "2-digit" }).format(i.scheduledFor)}
                        </time>
                        <Badge tone={STATE[i.state].tone}>{STATE[i.state].label}</Badge>
                      </span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        )}
      </Card>

      <Card>
        <CardHeader title="Default sending window" description="Applies to follow-ups outside a campaign. Campaigns have their own window." />
        <DefaultWindowForm initial={window} />
      </Card>

      <FollowUpsTable />
    </PageShell>
  );
}
