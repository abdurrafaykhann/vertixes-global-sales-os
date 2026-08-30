import { db } from "@/server/db";
import type { CompanyInput } from "@/lib/validation/crm";
import { logActivity } from "./activity";
import { ingestLead } from "./lead-ingestion";
import type { LeadStatus, ContactSeniority, WebsiteOpportunityTier } from "@prisma/client";

export interface LeadListFilters {
  search?: string;
  status?: LeadStatus;
  campaignId?: string;
  minLeadScore?: number;
  contactSeniority?: ContactSeniority;
  hasLinkedIn?: boolean;
  websiteOpportunityTier?: WebsiteOpportunityTier;
  sortBy?: "createdAt" | "leadScore" | "aiOpportunityScore" | "websiteScore";
  sortDir?: "asc" | "desc";
}

export async function listLeads(filters: LeadListFilters) {
  const contactConditions: Record<string, unknown> = {};
  if (filters.contactSeniority) contactConditions.seniority = filters.contactSeniority;
  if (filters.hasLinkedIn) contactConditions.linkedinUrl = { not: null };
  const hasContactFilter = Object.keys(contactConditions).length > 0;

  return db.lead.findMany({
    where: {
      status: filters.status,
      campaignId: filters.campaignId,
      leadScore:
        filters.minLeadScore !== undefined ? { gte: filters.minLeadScore } : undefined,
      websiteOpportunityTier: filters.websiteOpportunityTier,
      company: {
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
    },
    include: { company: { include: { contacts: true } }, campaign: true },
    orderBy: { [filters.sortBy ?? "createdAt"]: filters.sortDir ?? "desc" },
  });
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
