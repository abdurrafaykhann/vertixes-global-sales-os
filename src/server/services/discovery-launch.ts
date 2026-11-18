import { randomUUID } from "crypto";
import { start } from "workflow/api";
import { db } from "@/server/db";
import { discoveryWorkflow } from "@/workflows/discovery";
import { upsertJobStatus } from "./discovery-jobs";

export interface CampaignTarget {
  id: string;
  industry: string;
  location: string;
  companySizeRange: string | null;
  targetLeadCount: number;
}

/**
 * Creates the DiscoveryJob row up front (so the campaign shows "RUNNING" immediately) and starts the
 * durable discovery workflow. If the runner can't be started, the job is marked FAILED with the reason
 * and the error is returned, so the user sees it instead of a campaign stuck at "queued".
 */
export async function startDiscoveryForCampaign(campaign: CampaignTarget): Promise<{ jobId: string; error: string | null }> {
  const jobId = `campaign_${campaign.id}_${randomUUID()}`;
  await db.discoveryJob.create({
    data: {
      externalJobId: jobId,
      campaignId: campaign.id,
      status: "RUNNING",
      stage: "Queued",
      target: {
        industry: campaign.industry,
        location: campaign.location,
        companySize: campaign.companySizeRange,
        numberOfLeads: campaign.targetLeadCount || 10,
      },
    },
  });

  try {
    await start(discoveryWorkflow, [jobId, campaign.id]);
    return { jobId, error: null };
  } catch (err) {
    const message = `Couldn't start lead discovery: ${err instanceof Error ? err.message : String(err)}`;
    await upsertJobStatus({ jobId, campaignId: campaign.id, status: "FAILED", stage: "Failed", error: message });
    return { jobId, error: message };
  }
}
