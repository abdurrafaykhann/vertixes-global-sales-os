import { handle } from "@/server/services/outreach-campaigns/http";
import { undoMerge } from "@/server/services/crm/merge";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return handle(async (userId) => {
    await undoMerge(id, userId);
    return { ok: true };
  });
}
