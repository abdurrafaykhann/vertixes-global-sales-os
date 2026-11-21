import { handle } from "@/server/services/outreach-campaigns/http";
import { deleteView } from "@/server/services/crm/saved-views";

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return handle(async (userId) => {
    await deleteView(id, userId);
    return { ok: true };
  });
}
