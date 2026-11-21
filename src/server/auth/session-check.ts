import { isRole, type Role } from "@/server/rbac/policy";

/**
 * Decides whether a signed token is still good, given the user as the database has them NOW. Pure, so every
 * way a session can go stale is tested. This is what makes a deleted, deactivated or re-roled user lose access
 * immediately instead of when their token happens to expire.
 */
export interface DbUserState {
  role: string;
  disabledAt: Date | null;
  sessionVersion: number;
}

export type SessionVerdict = { ok: true; role: Role } | { ok: false; reason: "missing" | "disabled" | "stale" | "bad-role" | "legacy" };

/**
 * `tokenVersion` is undefined for tokens issued before sessions were versioned; those count as version 0.
 * `tokenRole` is the role claim stamped at sign-in. A token WITHOUT one predates roles: it is rejected ("legacy")
 * so the person is sent to sign in again. Accepting it for pages while the request proxy refuses it for data
 * calls would leave a half-working session (a dashboard shell whose every panel fails to load).
 */
export function checkSession(tokenVersion: number | undefined, user: DbUserState | null, tokenRole: unknown): SessionVerdict {
  if (typeof tokenRole !== "string" || tokenRole === "") return { ok: false, reason: "legacy" };
  if (!user) return { ok: false, reason: "missing" };
  if (user.disabledAt) return { ok: false, reason: "disabled" };
  if ((tokenVersion ?? 0) !== user.sessionVersion) return { ok: false, reason: "stale" };
  if (!isRole(user.role)) return { ok: false, reason: "bad-role" };
  return { ok: true, role: user.role };
}
