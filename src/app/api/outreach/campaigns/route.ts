import { campaignInputSchema } from "@/lib/validation/outreach-campaigns";
import { handle } from "@/server/services/outreach-campaigns/http";
import { CampaignValidationError, createOutreachCampaign, listOutreachCampaigns } from "@/server/services/outreach-campaigns/service";

export async function GET() {
  return handle(async () => ({ campaigns: await listOutreachCampaigns() }));
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  return handle(async (userId) => {
    const parsed = campaignInputSchema.safeParse(body);
    if (!parsed.success) throw new CampaignValidationError(parsed.error.issues.map((i) => i.message));
    return { campaign: await createOutreachCampaign(parsed.data, userId) };
  }, 201);
}
