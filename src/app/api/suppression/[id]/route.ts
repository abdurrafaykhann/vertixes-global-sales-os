import { handle } from "@/server/services/outreach-campaigns/http";
import { assertAdmin, AdminError } from "@/server/services/admin/guard";
import { removeSuppression } from "@/server/services/suppression";

/**
 * Removing an entry lets that address be emailed again, so it is for administrators only (the request proxy
 * enforces this too). Use it when an entry was added in error, e.g. a reply misread as an unsubscribe.
 */
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return handle(async (userId) => {
    await assertAdmin(userId);
    try {
      await removeSuppression(id, userId);
    } catch {
      throw new AdminError("That entry doesn't exist (it may already have been removed).", 404);
    }
    return { ok: true };
  });
}
