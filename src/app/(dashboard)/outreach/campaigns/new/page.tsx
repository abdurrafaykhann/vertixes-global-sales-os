import { PageShell } from "@/components/dashboard/page-shell";
import { db } from "@/server/db";
import { defaultValues } from "../builder-defaults";
import { CampaignBuilder } from "../campaign-builder";

export const dynamic = "force-dynamic";

export default async function NewOutreachCampaignPage() {
  const discovery = await db.campaign.findMany({ select: { id: true, name: true }, orderBy: { createdAt: "desc" } });
  // Default to the server's zone; the person can change it to their own.
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  return (
    <PageShell title="New outreach campaign" description="Choose who to email, when it may send, and the sequence. You'll preview the audience before launching.">
      <CampaignBuilder initial={defaultValues(tz)} discoveryCampaigns={discovery} />
    </PageShell>
  );
}
