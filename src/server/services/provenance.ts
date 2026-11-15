import type { FactMethod, FactStatus, FieldProvenance, LeadSourceType } from "@prisma/client";
import { db } from "@/server/db";

/**
 * Field-level provenance (audit F-07): where each fact about a company/contact came from
 * and how far it can be trusted. This is what lets the UI say "verified on their own
 * website (URL)" versus "from your CSV" versus "AI-inferred" versus "looked for, not found".
 *
 * Status semantics (strict):
 *   VERIFIED     observed directly on an authoritative source (e.g. a mailto: link on the
 *                company's own website). The source URL is recorded.
 *   UNVERIFIED   supplied by a person, a CSV or a data provider and NOT independently
 *                observed; or inferred by AI. Never shown as fact.
 *   UNAVAILABLE  we looked for it and did not find it. (No row at all = never checked.)
 */

export interface FactDescriptor {
  method: FactMethod;
  status: FactStatus;
  sourceUrl?: string | null;
  sourceName?: string | null;
  note?: string | null;
}

export interface FactInput extends FactDescriptor {
  entityType: "Contact" | "Company";
  entityId: string;
  field: string;
  value: string | null;
}

/** Default provenance for data that arrived through a lead source: never VERIFIED. */
export function defaultDescriptor(sourceType: LeadSourceType, sourceName?: string | null): FactDescriptor {
  switch (sourceType) {
    case "MANUAL":
      return { method: "USER_ENTERED", status: "UNVERIFIED", sourceName: sourceName ?? null };
    case "CSV":
      return { method: "CSV_IMPORT", status: "UNVERIFIED", sourceName: sourceName ?? null };
    case "N8N":
      return { method: "PROVIDER_DATA", status: "UNVERIFIED", sourceName: sourceName ?? null };
  }
}

/** A value found literally on the company's own page. Requires the URL it was found at. */
export function scrapedDescriptor(sourceUrl: string): FactDescriptor {
  return { method: "WEBSITE_SCRAPE", status: "VERIFIED", sourceUrl };
}

/** We searched a page and found nothing. */
export function unavailableDescriptor(sourceUrl: string | null, note: string): FactDescriptor {
  return { method: "WEBSITE_SCRAPE", status: "UNAVAILABLE", sourceUrl, note };
}

/** AI-inferred facts are never VERIFIED, whatever the model's confidence. */
export function inferredDescriptor(note: string | null): FactDescriptor {
  return { method: "AI_INFERRED", status: "UNVERIFIED", note };
}

/**
 * Pure rule for whether an incoming observation should replace what's stored:
 *  - "not found this time" never erases a known value;
 *  - an unverified restatement never downgrades a verified fact with the same value;
 *  - otherwise the latest observation wins.
 */
export function shouldReplace(
  existing: Pick<FieldProvenance, "status" | "value"> | null,
  incoming: Pick<FactInput, "status" | "value">,
): boolean {
  if (!existing) return true;
  if (incoming.status === "UNAVAILABLE" && existing.value !== null) return false;
  if (existing.status === "VERIFIED" && incoming.status === "UNVERIFIED" && existing.value === incoming.value) {
    return false;
  }
  return true;
}

export async function recordFact(input: FactInput): Promise<void> {
  const key = { entityType: input.entityType, entityId: input.entityId, field: input.field };
  const existing = await db.fieldProvenance.findUnique({
    where: { entityType_entityId_field: key },
    select: { status: true, value: true },
  });
  if (!shouldReplace(existing, input)) return;

  const data = {
    value: input.value,
    status: input.status,
    method: input.method,
    sourceUrl: input.sourceUrl ?? null,
    sourceName: input.sourceName ?? null,
    note: input.note ?? null,
    checkedAt: new Date(),
  };
  await db.fieldProvenance.upsert({
    where: { entityType_entityId_field: key },
    create: { ...key, ...data },
    update: data,
  });

  // Keep the legacy Contact columns truthful: they were never written before this layer.
  if (input.entityType === "Contact" && input.field === "email" && input.status === "VERIFIED") {
    await db.contact.update({
      where: { id: input.entityId },
      data: { isVerified: true, sourceUrl: input.sourceUrl ?? undefined },
    });
  }
}

export function getFacts(entityType: "Contact" | "Company", entityId: string): Promise<FieldProvenance[]> {
  return db.fieldProvenance.findMany({ where: { entityType, entityId }, orderBy: { field: "asc" } });
}
