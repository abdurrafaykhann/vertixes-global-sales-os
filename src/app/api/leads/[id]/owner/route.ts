import { z } from "zod";
import { handle } from "@/server/services/outreach-campaigns/http";
import { assignLeadOwner } from "@/server/services/crm/tasks-notes";
import { CampaignValidationError } from "@/server/services/outreach-campaigns/service";

const schema = z.object({ ownerId: z.string().nullable() });

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json().catch(() => null);
  return handle(async (userId) => {
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new CampaignValidationError(["Choose an owner, or none."]);
    await assignLeadOwner(id, parsed.data.ownerId, userId);
    return { ok: true };
  });
}
