import type { Prisma } from "@prisma/client";
import { db } from "@/server/db";

/**
 * Append-only audit trail for privileged and automated actions (audit F-06).
 *
 * `AuditLog` has no actor-type column yet (a dedicated column lands with the
 * integrity layer in M2), so the actor is recorded inside the stored JSON as
 * `after.actor` — see `AuditActor`. Reading code should use `readAuditActor`.
 *
 * Writing an audit entry must never break the action being audited, so failures
 * are logged and swallowed; the trade-off (a lost entry) is deliberately visible in
 * server logs rather than turning a successful send into an error.
 */

export type AuditActor = "USER" | "SYSTEM" | "AI";

export interface AuditInput {
  actor: AuditActor;
  /** The signed-in user, when `actor` is USER (or the user who triggered a SYSTEM/AI action). */
  userId?: string | null;
  /** Dotted verb, e.g. "outreach.send", "lead.bulk_delete". */
  action: string;
  entityType: string;
  entityId: string;
  before?: Prisma.InputJsonValue;
  /** Free-form details; the actor is added automatically. */
  detail?: Record<string, Prisma.InputJsonValue | null>;
}

export async function audit(input: AuditInput): Promise<void> {
  try {
    await db.auditLog.create({
      data: {
        userId: input.userId ?? null,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId,
        before: input.before,
        after: { actor: input.actor, ...(input.detail ?? {}) } as Prisma.InputJsonObject,
      },
    });
  } catch (err) {
    console.error(
      `[audit] FAILED to record ${input.action} on ${input.entityType}:${input.entityId}`,
      err instanceof Error ? err.message : err,
    );
  }
}

/** Extracts the actor recorded by `audit()` from a stored `after` value. */
export function readAuditActor(after: Prisma.JsonValue | null): AuditActor | null {
  if (after && typeof after === "object" && !Array.isArray(after)) {
    const actor = (after as Record<string, unknown>).actor;
    if (actor === "USER" || actor === "SYSTEM" || actor === "AI") return actor;
  }
  return null;
}
