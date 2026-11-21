import { z } from "zod";
import { handle } from "@/server/services/outreach-campaigns/http";
import { bulkAssignOwner } from "@/server/services/crm/tasks-notes";
import { CampaignValidationError } from "@/server/services/outreach-campaigns/service";

const schema = z.object({ leadIds: z.array(z.string().min(1)).min(1).max(1000), ownerId: z.string().nullable() });

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  return handle(async (userId) => {
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new CampaignValidationError(["Choose leads and an owner."]);
    return { updated: await bulkAssignOwner(parsed.data.leadIds, parsed.data.ownerId, userId) };
  });
}
