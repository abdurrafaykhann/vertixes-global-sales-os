import { z } from "zod";
import { handle } from "@/server/services/outreach-campaigns/http";
import { approveFollowUp, editFollowUp, rejectFollowUp } from "@/server/services/outreach-campaigns/review";
import { CampaignValidationError } from "@/server/services/outreach-campaigns/service";

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("approve") }),
  z.object({ action: z.literal("reject"), reason: z.string().max(500).optional() }),
  z.object({ action: z.literal("edit"), subject: z.string().min(1).max(300), body: z.string().min(1).max(5000) }),
]);

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json().catch(() => null);
  return handle(async (userId) => {
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new CampaignValidationError(["Choose approve, edit or reject."]);
    const a = parsed.data;
    if (a.action === "approve") return { followUp: await approveFollowUp(id, userId) };
    if (a.action === "reject") return { followUp: await rejectFollowUp(id, userId, a.reason ?? "") };
    return { followUp: await editFollowUp(id, { subject: a.subject, body: a.body }, userId) };
  });
}
