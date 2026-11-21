import { handle } from "@/server/services/outreach-campaigns/http";
import {
  CampaignValidationError,
  completeOutreachCampaign,
  launchOutreachCampaign,
  pauseOutreachCampaign,
  resumeOutreachCampaign,
} from "@/server/services/outreach-campaigns/service";

export async function POST(req: Request, { params }: { params: Promise<{ id: string; action: string }> }) {
  const { id, action } = await params;
  const body = (await req.json().catch(() => null)) as { reason?: string } | null;
  return handle(async (userId) => {
    switch (action) {
      case "launch": return { campaign: await launchOutreachCampaign(id, userId) };
      case "pause": return { campaign: await pauseOutreachCampaign(id, userId, body?.reason) };
      case "resume": return { campaign: await resumeOutreachCampaign(id, userId) };
      case "complete": return { campaign: await completeOutreachCampaign(id, userId) };
      default: throw new CampaignValidationError([`Unknown action "${action}".`]);
    }
  });
}
