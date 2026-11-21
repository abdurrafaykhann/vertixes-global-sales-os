import { campaignInputSchema } from "@/lib/validation/outreach-campaigns";
import { handle } from "@/server/services/outreach-campaigns/http";
import { CampaignValidationError, getOutreachCampaign, updateOutreachCampaign } from "@/server/services/outreach-campaigns/service";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return handle(async () => {
    const campaign = await getOutreachCampaign(id);
    if (!campaign) throw new Error("Campaign not found.");
    return { campaign };
  });
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json().catch(() => null);
  return handle(async (userId) => {
    const parsed = campaignInputSchema.safeParse(body);
    if (!parsed.success) throw new CampaignValidationError(parsed.error.issues.map((i) => i.message));
    return { campaign: await updateOutreachCampaign(id, parsed.data, userId) };
  });
}
