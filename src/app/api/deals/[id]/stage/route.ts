import { z } from "zod";
import { handle } from "@/server/services/outreach-campaigns/http";
import { changeDealStage } from "@/server/services/crm/deals";
import { CampaignValidationError } from "@/server/services/outreach-campaigns/service";

const schema = z.object({ stage: z.enum(["QUALIFYING", "PROPOSAL", "NEGOTIATION", "WON", "LOST"]) });

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json().catch(() => null);
  return handle(async (userId) => {
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new CampaignValidationError(["Choose a stage."]);
    return { deal: await changeDealStage(id, parsed.data.stage, userId) };
  });
}
