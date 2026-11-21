import type { Audience } from "@/lib/validation/outreach-campaigns";
import { EXCLUSION_TEXT, previewAudience } from "@/server/services/outreach-campaigns/audience";
import { handle } from "@/server/services/outreach-campaigns/http";
import { getOutreachCampaign } from "@/server/services/outreach-campaigns/service";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return handle(async () => {
    const campaign = await getOutreachCampaign(id);
    if (!campaign) throw new Error("Campaign not found.");
    const p = await previewAudience(campaign.audience as Audience, { excludeCampaignId: id });
    return {
      eligible: p.eligible,
      excluded: p.excluded.map((e) => ({ ...e, reasonText: EXCLUSION_TEXT[e.reason] })),
      truncated: p.truncated,
    };
  });
}
