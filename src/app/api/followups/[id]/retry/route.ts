import { handle } from "@/server/services/outreach-campaigns/http";
import { retryFollowUp } from "@/server/services/outreach-campaigns/review";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return handle(async (userId) => ({ followUp: await retryFollowUp(id, userId) }));
}
