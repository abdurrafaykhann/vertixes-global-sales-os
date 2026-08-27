import { db } from "@/server/db";
import type { CompanyInput } from "@/lib/validation/crm";
import { logActivity } from "./activity";
import type { LeadStatus } from "@prisma/client";

export interface LeadListFilters {
  search?: string;
  status?: LeadStatus;
  campaignId?: string;
  sortBy?: "createdAt" | "leadScore" | "aiOpportunityScore" | "websiteScore";
  sortDir?: "asc" | "desc";
}

export async function listLeads(filters: LeadListFilters) {
  return db.lead.findMany({
    where: {
      status: filters.status,
      campaignId: filters.campaignId,
      company: filters.search
        ? {
            OR: [
              { name: { contains: filters.search, mode: "insensitive" } },
              { domain: { contains: filters.search, mode: "insensitive" } },
              { industry: { contains: filters.search, mode: "insensitive" } },
              { location: { contains: filters.search, mode: "insensitive" } },
            ],
          }
        : undefined,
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
  const company = await db.company.create({ data: input.company });
  const lead = await db.lead.create({
    data: { companyId: company.id, campaignId: input.campaignId },
    include: { company: true, campaign: true },
  });

  await logActivity({
    companyId: company.id,
    leadId: lead.id,
    type: "LEAD_ADDED",
    message: `${company.name} added as a lead${input.campaignId ? " via campaign" : " manually"}.`,
  });

  return lead;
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
