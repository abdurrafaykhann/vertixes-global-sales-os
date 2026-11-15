import type { SuppressionEntry, SuppressionReason } from "@prisma/client";
import { db } from "@/server/db";
import { normalizeDomain, normalizeEmail } from "@/lib/normalize";
import { audit } from "./audit";

/**
 * Do-not-contact list (audit F-05). An entry blocks either one exact address or an
 * entire domain. SendGate consults it before every send; it is enforced at the send
 * layer, never advisory.
 */

export interface SuppressionMatch {
  reason: SuppressionReason;
  scope: "email" | "domain";
  value: string;
}

/** Pure matcher, unit-tested: does any entry cover this address? */
export function findSuppressionMatch(
  address: string,
  entries: Pick<SuppressionEntry, "email" | "domain" | "reason">[],
): SuppressionMatch | null {
  const email = normalizeEmail(address);
  if (!email || !email.includes("@")) return null;
  const domain = email.slice(email.lastIndexOf("@") + 1);

  for (const e of entries) {
    if (e.email && e.email === email) return { reason: e.reason, scope: "email", value: e.email };
  }
  for (const e of entries) {
    if (e.domain && (domain === e.domain || domain.endsWith(`.${e.domain}`))) {
      return { reason: e.reason, scope: "domain", value: e.domain };
    }
  }
  return null;
}

export async function checkSuppressed(address: string): Promise<SuppressionMatch | null> {
  const email = normalizeEmail(address);
  if (!email || !email.includes("@")) return null;
  const domain = email.slice(email.lastIndexOf("@") + 1);
  // Candidate domains: the address's own domain and every parent ("a.b.com" → "b.com").
  const labels = domain.split(".");
  const domains = labels.slice(0, -1).map((_, i) => labels.slice(i).join("."));
  const entries = await db.suppressionEntry.findMany({
    where: { OR: [{ email }, { domain: { in: domains } }] },
    select: { email: true, domain: true, reason: true },
  });
  return findSuppressionMatch(email, entries);
}

interface AddInput {
  email?: string;
  domain?: string;
  reason: SuppressionReason;
  source: string;
  note?: string;
  userId?: string | null;
}

/** Idempotent: adding an already-suppressed address/domain returns the existing entry. */
export async function addSuppression(input: AddInput): Promise<SuppressionEntry> {
  const email = normalizeEmail(input.email);
  const domain = input.domain ? normalizeDomain(input.domain) : null;
  if ((email ? 1 : 0) + (domain ? 1 : 0) !== 1) {
    throw new Error("A suppression entry needs exactly one of: email, domain.");
  }
  if (email && !email.includes("@")) throw new Error("Invalid email address.");

  const existing = await db.suppressionEntry.findFirst({
    where: email ? { email } : { domain },
  });
  if (existing) return existing;

  const entry = await db.suppressionEntry.create({
    data: { email, domain, reason: input.reason, source: input.source, note: input.note },
  });
  await audit({
    actor: input.userId ? "USER" : "SYSTEM",
    userId: input.userId ?? null,
    action: "suppression.add",
    entityType: "SuppressionEntry",
    entityId: entry.id,
    detail: { scope: email ? "email" : "domain", value: (email ?? domain) as string, reason: input.reason, source: input.source },
  });
  return entry;
}

export async function removeSuppression(id: string, userId: string): Promise<void> {
  const entry = await db.suppressionEntry.delete({ where: { id } });
  await audit({
    actor: "USER",
    userId,
    action: "suppression.remove",
    entityType: "SuppressionEntry",
    entityId: id,
    detail: { scope: entry.email ? "email" : "domain", value: (entry.email ?? entry.domain) as string, reason: entry.reason },
  });
}

export function listSuppressions(): Promise<SuppressionEntry[]> {
  return db.suppressionEntry.findMany({ orderBy: { createdAt: "desc" } });
}
