/**
 * Who may do what. Pure functions, no I/O, so the whole matrix can be tested (see policy.test.ts).
 *
 *   VIEWER  read-only: can look at everything, change nothing.
 *   MEMBER  does the day-to-day work (leads, outreach, approvals), but cannot manage people, secrets or
 *           system settings.
 *   ADMIN   everything, including users, key rotation and settings.
 *
 * Two layers use this: the request proxy (a fast, blanket check from the role in the session token) and the
 * `auth()` wrapper / route handlers (authoritative: the role is re-read from the database). Because a role
 * change or deactivation bumps the user's session version, a stale token can't outlive it.
 */
export type Role = "ADMIN" | "MEMBER" | "VIEWER";
export const ROLES: Role[] = ["ADMIN", "MEMBER", "VIEWER"];

export const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Paths only an ADMIN may use for anything but reading. Matching is by whole path segment, so
 * "/api/admin" covers "/api/admin/users" but not "/api/adminx".
 */
export const ADMIN_ONLY_PREFIXES = [
  "/api/admin",
  "/api/integrations/vault",
  "/api/settings",
  "/api/demo-data",
] as const;

/** Mutating requests any signed-in user may make regardless of role (signing in and out). */
export const ROLE_EXEMPT_PREFIXES = ["/api/auth"] as const;

/** Pages (not API) that only an ADMIN may open. */
export const ADMIN_ONLY_PAGES = ["/admin"] as const;

const matchesPrefix = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`);
const normalise = (path: string) => (path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path).toLowerCase();

export interface Decision {
  allowed: boolean;
  reason?: string;
}

export function isRole(v: unknown): v is Role {
  return typeof v === "string" && (ROLES as string[]).includes(v);
}

/** Can this role make this request? An unknown/missing role is treated as no access, never as admin. */
export function decide(role: string | null | undefined, method: string, rawPath: string): Decision {
  if (!isRole(role)) return { allowed: false, reason: "Your account has no valid role." };
  const path = normalise(rawPath);
  const m = method.toUpperCase();

  if (ADMIN_ONLY_PAGES.some((p) => matchesPrefix(path, p)) && role !== "ADMIN") return { allowed: false, reason: "Only an administrator can open this page." };
  if (!path.startsWith("/api/")) return { allowed: true };
  if (ROLE_EXEMPT_PREFIXES.some((p) => matchesPrefix(path, p))) return { allowed: true };

  if (SAFE_METHODS.has(m)) {
    // The admin area (user list, audit log, exports) is for administrators even to read. /api/users is just the
    // owner picker (id and name) and stays readable.
    if (role !== "ADMIN" && matchesPrefix(path, "/api/admin")) return { allowed: false, reason: "Only an administrator can view this." };
    return { allowed: true };
  }
  if (role === "VIEWER") return { allowed: false, reason: "Your account is read-only." };
  // Adding someone to the do-not-contact list is always safe; removing them lets them be emailed again.
  if (m === "DELETE" && matchesPrefix(path, "/api/suppression") && role !== "ADMIN") return { allowed: false, reason: "Only an administrator can remove someone from the do-not-contact list." };
  if (role === "MEMBER" && ADMIN_ONLY_PREFIXES.some((p) => matchesPrefix(path, p))) return { allowed: false, reason: "Only an administrator can change this." };
  return { allowed: true };
}

/** A role's permission to manage users is the only thing the user-admin service needs to ask. */
export const canManageUsers = (role: string | null | undefined) => role === "ADMIN";
