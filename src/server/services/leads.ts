import { db } from "@/server/db";
import type { CompanyInput } from "@/lib/validation/crm";
import { logActivity } from "./activity";
import { ingestLead } from "./lead-ingestion";
import type { LeadStatus, ContactSeniority, Prisma, WebsiteOpportunityTier } from "@prisma/client";

export interface LeadListFilters {
  search?: string;
  status?: LeadStatus;
  campaignId?: string;
  minLeadScore?: number;
  contactSeniority?: ContactSeniority;
  hasLinkedIn?: boolean;
  websiteOpportunityTier?: WebsiteOpportunityTier;
  industry?: string;
  sortBy?: "createdAt" | "leadScore" | "aiOpportunityScore" | "websiteScore";
  sortDir?: "asc" | "desc";
}

export function buildLeadFilter(filters: LeadListFilters): Prisma.LeadWhereInput {
  const contactConditions: Record<string, unknown> = {};
  if (filters.contactSeniority) contactConditions.seniority = filters.contactSeniority;
  if (filters.hasLinkedIn) contactConditions.linkedinUrl = { not: null };
  const hasContactFilter = Object.keys(contactConditions).length > 0;

  return {
    status: filters.status,
    campaignId: filters.campaignId,
    leadScore:
      filters.minLeadScore !== undefined ? { gte: filters.minLeadScore } : undefined,
    websiteOpportunityTier: filters.websiteOpportunityTier,
    company: {
      ...(filters.industry ? { industry: { equals: filters.industry, mode: "insensitive" } } : {}),
      ...(filters.search
        ? {
            OR: [
              { name: { contains: filters.search, mode: "insensitive" } },
              { domain: { contains: filters.search, mode: "insensitive" } },
              { industry: { contains: filters.search, mode: "insensitive" } },
              { location: { contains: filters.search, mode: "insensitive" } },
            ],
          }
        : {}),
      ...(hasContactFilter ? { contacts: { some: contactConditions } } : {}),
    },
  };
}

export async function listLeads(filters: LeadListFilters) {
  return db.lead.findMany({
    where: buildLeadFilter(filters),
    include: { company: { include: { contacts: true } }, campaign: true },
    orderBy: buildLeadOrderBy(filters.sortBy, filters.sortDir),
  });
}

/**
 * Score columns are nullable. Postgres sorts NULLs first on DESC, which put unscored leads at
 * the top of "highest score first". Unscored leads always sort last, in either direction.
 */
export function buildLeadOrderBy(
  sortBy: "createdAt" | "leadScore" | "aiOpportunityScore" | "websiteScore" = "createdAt",
  sortDir: "asc" | "desc" = "desc",
): Prisma.LeadOrderByWithRelationInput {
  if (sortBy === "createdAt") return { createdAt: sortDir };
  return { [sortBy]: { sort: sortDir, nulls: "last" } };
}

export async function getLead(id: string) {
  return db.lead.findUnique({
    where: { id },
    include: {
      company: { include: { contacts: true, activities: { orderBy: { createdAt: "desc" } } } },
      campaign: true,
    },
  });
}

export async function createLeadWithCompany(input: {
  company: CompanyInput;
  campaignId?: string;
}) {
  const result = await ingestLead({
    company: input.company,
    campaignId: input.campaignId,
    sourceType: "MANUAL",
  });

  return db.lead.findUniqueOrThrow({
    where: { id: result.leadId! },
    include: { company: true, campaign: true },
  });
}

export async function updateLeadStatus(id: string, status: LeadStatus) {
  const lead = await db.lead.update({
    where: { id },
    data: { status },
    include: { company: true },
  });

  await logActivity({
    companyId: lead.companyId,
    leadId: lead.id,
    type: "STATUS_CHANGED",
    message: `${lead.company.name} moved to ${status.replaceAll("_", " ")}.`,
    metadata: { status },
  });

  return lead;
}

/** Real industries actually on file, for the Leads page's grouping filter — never a fixed/guessed list. */
export async function listLeadIndustries(): Promise<{ industry: string; count: number }[]> {
  const leads = await db.lead.findMany({ select: { company: { select: { industry: true } } } });
  const counts = new Map<string, number>();
  for (const l of leads) {
    const key = l.company.industry?.trim();
    if (!key) continue;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([industry, count]) => ({ industry, count }))
    .sort((a, b) => b.count - a.count);
}

export async function deleteLeads(leadIds: string[]): Promise<number> {
  const leads = await db.lead.findMany({ where: { id: { in: leadIds } }, include: { company: true } });

  // Logged against the company only (leadId omitted) — the Lead row
  // itself is about to not exist, and Activity.leadId is a real FK, so
  // referencing a soon-to-be-deleted id here would fail the write.
  await Promise.all(
    leads.map((lead) =>
      logActivity({
        companyId: lead.companyId,
        type: "LEAD_DELETED",
        message: `Lead for ${lead.company.name} deleted.`,
      }),
    ),
  );

  const result = await db.lead.deleteMany({ where: { id: { in: leadIds } } });
  return result.count;
}

export async function bulkUpdateLeadStatus(leadIds: string[], status: LeadStatus) {
  const leads = await db.lead.findMany({
    where: { id: { in: leadIds } },
    include: { company: true },
  });

  await db.lead.updateMany({ where: { id: { in: leadIds } }, data: { status } });

  await Promise.all(
    leads.map((lead) =>
      logActivity({
        companyId: lead.companyId,
        leadId: lead.id,
        type: "STATUS_CHANGED",
        message: `${lead.company.name} moved to ${status.replaceAll("_", " ")} (bulk update).`,
        metadata: { status },
      }),
    ),
  );

  return leads.length;
}
