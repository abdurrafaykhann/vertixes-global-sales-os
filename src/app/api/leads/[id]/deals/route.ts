import { z } from "zod";
import { handle } from "@/server/services/outreach-campaigns/http";
import { createDeal, listDealsForLead } from "@/server/services/crm/deals";
import { CampaignValidationError } from "@/server/services/outreach-campaigns/service";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return handle(async () => ({ deals: await listDealsForLead(id) }));
}

const schema = z.object({
  name: z.string().min(1).max(200),
  valueMinor: z.number().int().min(0).nullish(),
  currency: z.string().regex(/^[A-Z]{3}$/).optional(),
  expectedCloseOn: z.string().datetime().nullish(),
});

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json().catch(() => null);
  return handle(async (userId) => {
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new CampaignValidationError(["Check the deal's name, value and currency."]);
    const { expectedCloseOn, ...rest } = parsed.data;
    return { deal: await createDeal(id, { ...rest, expectedCloseOn: expectedCloseOn ? new Date(expectedCloseOn) : null }, userId) };
  }, 201);
}
