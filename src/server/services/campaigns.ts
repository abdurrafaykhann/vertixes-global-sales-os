import { db } from "@/server/db";
import type { CampaignInput } from "@/lib/validation/crm";
import { logActivity } from "./activity";
import { getLeadProvider } from "@/server/providers/lead-provider";
import { ingestLead } from "./lead-ingestion";

export async function listCampaigns() {
  return db.campaign.findMany({
    orderBy: { createdAt: "desc" },
    include: { _count: { select: { leads: true } } },
  });
}

export async function getCampaign(id: string) {
  return db.campaign.findUnique({
    where: { id },
    include: { leads: { include: { company: true } } },
  });
}

/**
 * Creates the campaign, then attempts real lead discovery via the
 * configured LeadProvider. If none is configured, the campaign is still
 * created — it simply starts with zero leads, which the user fills in
 * via "Add Lead" — rather than fabricating results.
 */
export async function createCampaign(input: CampaignInput, createdById?: string) {
  const campaign = await db.campaign.create({
    data: { ...input, createdById },
  });

  await logActivity({
    type: "CAMPAIGN_CREATED",
    message: `Campaign "${campaign.name}" created (${campaign.industry}, ${campaign.location}).`,
  });

  const provider = getLeadProvider();
  let discoveredCount = 0;
  let discoveryError: string | null = null;

  if (provider.isConfigured()) {
    try {
      const companies = await provider.search({
        industry: input.industry,
        location: input.location,
        companySizeRange: input.companySizeRange,
        limit: input.targetLeadCount,
      });

      for (const companyInput of companies) {
        // Same shared ingestion layer CSV import and manual entry use —
        // see server/services/lead-ingestion.ts. This is also the path
        // a future n8n-triggered discovery webhook would call.
        await ingestLead({
          company: companyInput,
          campaignId: campaign.id,
          sourceType: "N8N",
          sourceName: provider.name,
        });
        discoveredCount++;
      }
    } catch (err) {
      discoveryError = err instanceof Error ? err.message : "Lead discovery failed.";
    }
  } else {
    discoveryError =
      "No lead discovery provider is configured — add companies manually from this campaign, or configure a search provider in Settings.";
  }

  return { campaign, discoveredCount, discoveryError };
}
