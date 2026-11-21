import { db } from "@/server/db";
import { canManageUsers } from "@/server/rbac/policy";

/** An error a person can act on. `status` is the HTTP status the API should answer with. */
export class AdminError extends Error {
  constructor(
    message: string,
    readonly status: 403 | 404 | 409 | 422 = 422,
  ) {
    super(message);
    this.name = "AdminError";
  }
}

/**
 * Authoritative admin check, from the database (not the token). The request proxy already blocks non-admins
 * from /api/admin; this is the second lock, so the area stays closed even if the proxy were bypassed or the
 * matcher changed.
 */
export async function assertAdmin(userId: string): Promise<void> {
  const u = await db.user.findUnique({ where: { id: userId }, select: { role: true, disabledAt: true } });
  if (!u || u.disabledAt || !canManageUsers(u.role)) throw new AdminError("Only an administrator can do this.", 403);
}
