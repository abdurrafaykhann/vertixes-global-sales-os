import { db } from "@/server/db";
import type { CampaignInput } from "@/lib/validation/crm";
import { logActivity } from "./activity";
import { startDiscoveryForCampaign } from "./discovery-launch";

export async function listCampaigns() {
  return db.campaign.findMany({
    orderBy: { createdAt: "desc" },
    include: {
      _count: { select: { leads: true } },
      discoveryJobs: { orderBy: { createdAt: "desc" }, take: 1 },
    },
  });
}

export async function getCampaign(id: string) {
  return db.campaign.findUnique({
    where: { id },
    include: { leads: { include: { company: true } } },
  });
}


/**
 * Creates the campaign, then starts durable lead discovery (Google Places when configured, otherwise the
 * free OpenStreetMap provider). The DiscoveryJob row exists immediately so the campaign shows its status;
 * results arrive when the workflow completes. A failure to start is reported, never hidden.
 */
export async function createCampaign(input: CampaignInput, createdById?: string) {
  const campaign = await db.campaign.create({
    data: { ...input, createdById },
  });

  await logActivity({
    type: "CAMPAIGN_CREATED",
    message: `Campaign "${campaign.name}" created (${campaign.industry}, ${campaign.location}).`,
  });

  const { jobId, error } = await startDiscoveryForCampaign(campaign);
  return {
    campaign,
    discoveryStarted: error === null,
    jobId,
    discoveredCount: null as number | null,
    discoveryError: error,
  };
}
