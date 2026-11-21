import Link from "next/link";
import { Plus } from "lucide-react";
import { PageShell } from "@/components/dashboard/page-shell";
import { Badge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { getKillSwitch } from "@/server/services/outreach-campaigns/kill-switch";
import { STATUS_LABEL, STATUS_TONE } from "@/server/services/outreach-campaigns/labels";
import { listOutreachCampaigns } from "@/server/services/outreach-campaigns/service";
import { KillSwitchPanel } from "./kill-switch-panel";

export const dynamic = "force-dynamic";

export default async function OutreachCampaignsPage() {
  const [campaigns, kill] = await Promise.all([listOutreachCampaigns(), getKillSwitch()]);
  return (
    <PageShell
      title="Outreach campaigns"
      description="Sequences of emails to a chosen audience, with sending windows and daily caps. Every email is approved by a person before it goes, and a kill switch stops everything at once."
      actions={
        <Link href="/outreach/campaigns/new" className={buttonClasses("primary")}>
          <Plus className="h-4 w-4" aria-hidden />
          New campaign
        </Link>
      }
    >
      <KillSwitchPanel on={kill.on} reason={kill.reason} at={kill.at} />
      {campaigns.length === 0 ? (
        <Card>
          <EmptyState title="No outreach campaigns yet" description="Create one to email a group of researched leads in a sequence, with every message reviewed first." />
        </Card>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {campaigns.map((c) => (
            <li key={c.id}>
              <Link href={`/outreach/campaigns/${c.id}`} className="block rounded-lg border border-border bg-surface-raised p-4 transition-colors hover:border-border-strong">
                <div className="flex items-start justify-between gap-3">
                  <h2 className="text-sm font-semibold">{c.name}</h2>
                  <Badge tone={STATUS_TONE[c.status]}>{STATUS_LABEL[c.status]}</Badge>
                </div>
                <p className="mt-2 text-[13px] text-muted">
                  {c.steps.length} step{c.steps.length === 1 ? "" : "s"} · up to {c.dailyCap}/day · {c.windowStartHour}:00-{c.windowEndHour}:00 {c.timezone}
                </p>
                <p className="mt-1 text-[13px] tabular-nums text-muted">
                  {c._count.outreaches} first email{c._count.outreaches === 1 ? "" : "s"} · {c._count.followUps} follow-up{c._count.followUps === 1 ? "" : "s"}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </PageShell>
  );
}
