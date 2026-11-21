import { z } from "zod";
import { handle } from "@/server/services/outreach-campaigns/http";
import { mergeCompanies } from "@/server/services/crm/merge";
import { CampaignValidationError } from "@/server/services/outreach-campaigns/service";

const schema = z.object({ primaryId: z.string().min(1), mergedId: z.string().min(1) });

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  return handle(async (userId) => {
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new CampaignValidationError(["Choose the company to keep and the one to merge into it."]);
    const rec = await mergeCompanies(parsed.data.primaryId, parsed.data.mergedId, userId);
    return { mergeRecordId: rec.id };
  });
}
