import { db } from "@/server/db";
import type { Company, Contact, LeadSourceType } from "@prisma/client";
import { normalizeDomain, normalizeEmail } from "@/lib/normalize";
import { logActivity } from "./activity";
import { defaultDescriptor, recordFact, type FactDescriptor } from "./provenance";

/**
 * The single ingestion entrypoint for every lead source — manual entry,
 * CSV import, and (later) automated n8n discovery all funnel through
 * this function rather than each having their own create-a-lead logic.
 * See docs/workflows.md §Lead ingestion for the shared-pipeline diagram.
 */

export interface IngestCompanyInput {
  name: string;
  domain?: string;
  website?: string;
  industry?: string;
  location?: string;
  sizeRange?: string;
  description?: string;
  source?: string;
}

export interface IngestContactInput {
  name?: string;
  jobTitle?: string;
  email?: string;
  phone?: string;
  linkedinUrl?: string;
  facebookUrl?: string;
  instagramUrl?: string;
  /**
   * Per-field provenance overriding the source default (e.g. an email read from the
   * company's own website). INTERNAL: set only by our own code — never populated from
   * an external payload, or a caller could mark its own data VERIFIED.
   */
  provenance?: Partial<Record<ContactFactField, FactDescriptor>>;
}

const CONTACT_FACT_FIELDS = ["email", "phone", "jobTitle", "linkedinUrl", "facebookUrl", "instagramUrl"] as const;
export type ContactFactField = (typeof CONTACT_FACT_FIELDS)[number];

/** Records where each supplied contact field came from (audit F-07). `only` limits it to newly-filled fields. */
async function recordContactFacts(
  contactId: string,
  c: IngestContactInput,
  sourceType: LeadSourceType,
  sourceName: string | undefined,
  only?: Set<ContactFactField>,
): Promise<void> {
  const base = defaultDescriptor(sourceType, sourceName);
  for (const field of CONTACT_FACT_FIELDS) {
    if (only && !only.has(field)) continue;
    const raw = c[field];
    const override = c.provenance?.[field];
    const value = raw ? (field === "email" ? normalizeEmail(raw) : raw) : null;
    if (value) {
      await recordFact({ entityType: "Contact", entityId: contactId, field, value, ...(override ?? base) });
    } else if (override?.status === "UNAVAILABLE") {
      await recordFact({ entityType: "Contact", entityId: contactId, field, value: null, ...override });
    }
  }
}

export interface IngestLeadInput {
  company: IngestCompanyInput;
  contact?: IngestContactInput;
  campaignId?: string;
  sourceType: LeadSourceType;
  sourceName?: string;
  externalId?: string;
  notes?: string;
  leadScore?: number;
  importBatchId?: string;
  /** When a duplicate company is found: "skip" leaves the existing row untouched (default), "update" fills in blank fields from the new data. */
  duplicateStrategy?: "skip" | "update";
  /** Pre-built lookup index for batch imports — see buildLeadIngestionIndex(). Avoids an O(rows × companies) full-table scan per row. */
  index?: LeadIngestionIndex;
}

export interface IngestResult {
  outcome: "created" | "duplicate_skipped" | "duplicate_updated";
  companyId: string;
  leadId: string | null;
  contactId: string | null;
}

/**
 * Pre-loads every company/contact once so a batch import (CSV, or a
 * future large n8n discovery result) doesn't re-scan the whole table
 * for every single row. Kept up to date in-place as ingestLead()
 * creates new rows, so two CSV rows for the same new company still
 * dedupe against each other within one batch.
 */
export interface LeadIngestionIndex {
  byDomain: Map<string, Company>;
  byName: Map<string, Company>;
  contactsByEmail: Map<string, Contact>;
}

export async function buildLeadIngestionIndex(): Promise<LeadIngestionIndex> {
  const [companies, contacts] = await Promise.all([db.company.findMany(), db.contact.findMany()]);

  const byDomain = new Map<string, Company>();
  const byName = new Map<string, Company>();
  for (const c of companies) {
    const domain = normalizeDomain(c.domain);
    if (domain && !byDomain.has(domain)) byDomain.set(domain, c);
    const name = c.name.trim().toLowerCase();
    if (!byName.has(name)) byName.set(name, c);
  }

  const contactsByEmail = new Map<string, Contact>();
  for (const contact of contacts) {
    const email = normalizeEmail(contact.email);
    if (email && !contactsByEmail.has(email)) contactsByEmail.set(email, contact);
  }

  return { byDomain, byName, contactsByEmail };
}

async function findExistingCompany(
  company: IngestCompanyInput,
  index?: LeadIngestionIndex,
): Promise<Company | null> {
  const domain = normalizeDomain(company.domain || company.website);
  const name = company.name.trim().toLowerCase();

  if (index) {
    return (domain && index.byDomain.get(domain)) || index.byName.get(name) || null;
  }

  if (domain) {
    const all = await db.company.findMany({ where: { NOT: { domain: null } } });
    const match = all.find((c) => normalizeDomain(c.domain) === domain);
    if (match) return match;
  }
  return db.company.findFirst({ where: { name: { equals: company.name.trim(), mode: "insensitive" } } });
}

async function findExistingContactByEmail(
  email: string | undefined,
  index?: LeadIngestionIndex,
): Promise<Contact | null> {
  const normalized = normalizeEmail(email);
  if (!normalized) return null;

  if (index) return index.contactsByEmail.get(normalized) ?? null;

  const all = await db.contact.findMany({ where: { NOT: { email: null } } });
  return all.find((c) => normalizeEmail(c.email) === normalized) ?? null;
}

export async function ingestLead(input: IngestLeadInput): Promise<IngestResult> {
  const { index } = input;
  const domain = normalizeDomain(input.company.domain || input.company.website);
  const existingCompany = await findExistingCompany(input.company, index);
  const strategy = input.duplicateStrategy ?? "skip";

  let company = existingCompany;
  let outcome: IngestResult["outcome"] = "created";

  if (existingCompany) {
    if (strategy === "update") {
      company = await db.company.update({
        where: { id: existingCompany.id },
        data: {
          domain: existingCompany.domain ?? domain ?? undefined,
          website: existingCompany.website ?? input.company.website ?? undefined,
          industry: existingCompany.industry ?? input.company.industry ?? undefined,
          location: existingCompany.location ?? input.company.location ?? undefined,
          sizeRange: existingCompany.sizeRange ?? input.company.sizeRange ?? undefined,
          description: existingCompany.description ?? input.company.description ?? undefined,
        },
      });
      outcome = "duplicate_updated";
    } else {
      outcome = "duplicate_skipped";
    }
  } else {
    company = await db.company.create({
      data: {
        name: input.company.name,
        domain: domain ?? input.company.domain,
        website: input.company.website,
        industry: input.company.industry,
        location: input.company.location,
        sizeRange: input.company.sizeRange,
        description: input.company.description,
        technologies: [],
        source: input.company.source ?? sourceLabel(input.sourceType, input.sourceName),
      },
    });
    if (index) {
      const newDomain = normalizeDomain(company.domain);
      if (newDomain) index.byDomain.set(newDomain, company);
      index.byName.set(company.name.trim().toLowerCase(), company);
    }
  }

  if (!company) throw new Error("Failed to resolve company for lead ingestion");

  // Contact — same duplicate-aware logic, scoped by email. A contact
  // with only a phone/email and no known person (common from
  // OpenStreetMap discovery) is still real, contactable data and must
  // not be silently dropped just because no name was given.
  let contactId: string | null = null;
  if (input.contact?.name || input.contact?.email || input.contact?.phone) {
    const existingContact = input.contact.email
      ? await findExistingContactByEmail(input.contact.email, index)
      : null;

    if (existingContact) {
      contactId = existingContact.id;
      if (strategy === "update") {
        await db.contact.update({
          where: { id: existingContact.id },
          data: {
            jobTitle: existingContact.jobTitle ?? input.contact.jobTitle ?? undefined,
            phone: existingContact.phone ?? input.contact.phone ?? undefined,
            linkedinUrl: existingContact.linkedinUrl ?? input.contact.linkedinUrl ?? undefined,
            facebookUrl: existingContact.facebookUrl ?? input.contact.facebookUrl ?? undefined,
            instagramUrl: existingContact.instagramUrl ?? input.contact.instagramUrl ?? undefined,
          },
        });
        // Only fields that were blank and are now filled have a new source to record.
        const filled = new Set<ContactFactField>(
          CONTACT_FACT_FIELDS.filter((f) => f !== "email" && !existingContact[f] && Boolean(input.contact?.[f])),
        );
        if (filled.size > 0) {
          await recordContactFacts(existingContact.id, input.contact, input.sourceType, input.sourceName, filled);
        }
      }
    } else {
      const contact = await db.contact.create({
        data: {
          companyId: company.id,
          // No named person was found — "General Contact" labels this
          // as the company's general channel rather than implying
          // (fabricating) a specific person's identity.
          name: input.contact.name ?? "General Contact",
          jobTitle: input.contact.jobTitle,
          email: input.contact.email ? normalizeEmail(input.contact.email) : undefined,
          phone: input.contact.phone,
          linkedinUrl: input.contact.linkedinUrl,
          facebookUrl: input.contact.facebookUrl,
          instagramUrl: input.contact.instagramUrl,
        },
      });
      contactId = contact.id;
      await recordContactFacts(contact.id, input.contact, input.sourceType, input.sourceName);
      if (index) {
        const email = normalizeEmail(contact.email);
        if (email) index.contactsByEmail.set(email, contact);
      }
    }
  }

  // duplicateStrategy only controls whether an existing company's blank
  // fields get filled in — a Lead is always ensured to exist for this
  // (company, campaign) pair, so re-importing the same row twice is a
  // no-op rather than an error. Looked up manually (rather than a
  // Prisma compound-unique upsert) because Postgres doesn't treat NULL
  // campaignId as a stable unique key to upsert against.
  const existingLead = await db.lead.findFirst({
    where: { companyId: company.id, campaignId: input.campaignId ?? null },
  });
  const lead =
    existingLead ??
    (await db.lead.create({
      data: {
        companyId: company.id,
        campaignId: input.campaignId,
        leadScore: input.leadScore,
        sourceType: input.sourceType,
        sourceName: input.sourceName,
        externalId: input.externalId,
        notes: input.notes,
        importBatchId: input.importBatchId,
      },
    }));

  await logActivity({
    companyId: company.id,
    leadId: lead.id,
    type: outcome === "duplicate_updated" ? "LEAD_ADDED" : activityTypeFor(input.sourceType),
    message: activityMessage(company.name, input.sourceType, input.sourceName, outcome),
  });

  return { outcome, companyId: company.id, leadId: lead.id, contactId };
}

function sourceLabel(sourceType: LeadSourceType, sourceName?: string): string {
  if (sourceType === "CSV") return `CSV import${sourceName ? ` (${sourceName})` : ""}`;
  if (sourceType === "N8N") return `Automated discovery${sourceName ? ` (${sourceName})` : ""}`;
  return "Manual entry";
}

function activityTypeFor(sourceType: LeadSourceType): "LEAD_IMPORTED" | "LEAD_DISCOVERED" | "LEAD_ADDED" {
  if (sourceType === "CSV") return "LEAD_IMPORTED";
  if (sourceType === "N8N") return "LEAD_DISCOVERED";
  return "LEAD_ADDED";
}

function activityMessage(
  companyName: string,
  sourceType: LeadSourceType,
  sourceName: string | undefined,
  outcome: IngestResult["outcome"],
): string {
  const suffix = outcome === "duplicate_updated" ? " (existing record updated)" : "";
  if (sourceType === "CSV") return `${companyName} imported via CSV${sourceName ? ` (${sourceName})` : ""}.${suffix}`;
  if (sourceType === "N8N") return `${companyName} discovered automatically.${suffix}`;
  return `${companyName} added as a lead manually.${suffix}`;
}
