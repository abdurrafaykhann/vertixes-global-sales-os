import { handle } from "@/server/services/outreach-campaigns/http";
import { deleteNote } from "@/server/services/crm/tasks-notes";

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return handle(async (userId) => {
    await deleteNote(id, userId);
    return { ok: true };
  });
}
