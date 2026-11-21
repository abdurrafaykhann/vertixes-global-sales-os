import { z } from "zod";
import { handle } from "@/server/services/outreach-campaigns/http";
import { assertAdmin, AdminError } from "@/server/services/admin/guard";
import { updateUser } from "@/server/services/admin/users";

const schema = z.object({ role: z.enum(["ADMIN", "MEMBER", "VIEWER"]).optional(), disabled: z.boolean().optional(), newPassword: z.string().max(200).optional() });

/** Change a role, deactivate or reactivate, or reset a password. Any of these ends that person's open sessions. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json().catch(() => null);
  return handle(async (userId) => {
    await assertAdmin(userId);
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new AdminError("That change isn't valid.");
    return { user: await updateUser(id, parsed.data, userId) };
  });
}
