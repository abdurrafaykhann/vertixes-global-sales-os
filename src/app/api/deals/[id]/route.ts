import { z } from "zod";
import { handle } from "@/server/services/outreach-campaigns/http";
import { deleteDeal, updateDeal } from "@/server/services/crm/deals";
import { CampaignValidationError } from "@/server/services/outreach-campaigns/service";

const schema = z.object({
  name: z.string().min(1).max(200).optional(),
  valueMinor: z.number().int().min(0).nullable().optional(),
  currency: z.string().regex(/^[A-Z]{3}$/).optional(),
  expectedCloseOn: z.string().datetime().nullable().optional(),
  ownerId: z.string().nullable().optional(),
});

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json().catch(() => null);
  return handle(async (userId) => {
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new CampaignValidationError(["Check the deal's details."]);
    const { expectedCloseOn, ...rest } = parsed.data;
    return { deal: await updateDeal(id, { ...rest, ...(expectedCloseOn !== undefined ? { expectedCloseOn: expectedCloseOn ? new Date(expectedCloseOn) : null } : {}) }, userId) };
  });
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return handle(async (userId) => {
    await deleteDeal(id, userId);
    return { ok: true };
  });
}
