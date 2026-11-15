import { db } from "@/server/db";
import { audit } from "@/server/services/audit";

/**
 * Brute-force protection for the credentials login (audit F-13).
 *
 * Failed attempts are recorded in AuditLog (action "auth.login_failed", keyed by the
 * normalised email), so the count is shared across every serverless instance and
 * needs no new table. After MAX_FAILURES within WINDOW_MS the account refuses logins
 * — even with the correct password — until the oldest failures age out of the window.
 *
 * Trade-off, accepted for a single-owner app: someone who knows the owner's email can
 * lock the owner out for up to WINDOW_MS. That is preferable to unlimited guessing.
 */
export const LOGIN_MAX_FAILURES = 8;
export const LOGIN_WINDOW_MS = 15 * 60 * 1000;

export function normalizeLoginEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Pure decision, unit-tested. */
export function isLockedOut(failuresInWindow: number, max: number = LOGIN_MAX_FAILURES): boolean {
  return failuresInWindow >= max;
}

export async function countRecentLoginFailures(email: string, now: number = Date.now()): Promise<number> {
  return db.auditLog.count({
    where: {
      action: "auth.login_failed",
      entityType: "User",
      entityId: normalizeLoginEmail(email),
      createdAt: { gte: new Date(now - LOGIN_WINDOW_MS) },
    },
  });
}

export async function recordLoginFailure(email: string): Promise<void> {
  await audit({
    actor: "SYSTEM",
    action: "auth.login_failed",
    entityType: "User",
    entityId: normalizeLoginEmail(email),
  });
}

export async function recordLoginSuccess(userId: string, email: string): Promise<void> {
  await audit({
    actor: "USER",
    userId,
    action: "auth.login_success",
    entityType: "User",
    entityId: normalizeLoginEmail(email),
  });
}
