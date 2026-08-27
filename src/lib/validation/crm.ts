import { z } from "zod";

export const companyInputSchema = z.object({
  name: z.string().min(1),
  domain: z.string().optional(),
  website: z.string().optional(),
  industry: z.string().optional(),
  location: z.string().optional(),
  sizeRange: z.string().optional(),
  estimatedRevenue: z.string().optional(),
  description: z.string().optional(),
  technologies: z.array(z.string()).default([]),
  source: z.string().optional(),
});
export type CompanyInput = z.infer<typeof companyInputSchema>;

export const contactInputSchema = z.object({
  companyId: z.string().min(1),
  name: z.string().min(1),
  jobTitle: z.string().optional(),
  email: z.string().email().optional().or(z.literal("")),
  linkedinUrl: z.string().optional(),
  sourceUrl: z.string().optional(),
});
export type ContactInput = z.infer<typeof contactInputSchema>;

export const campaignInputSchema = z.object({
  name: z.string().min(1),
  industry: z.string().min(1),
  location: z.string().min(1),
  companySizeRange: z.string().optional(),
  opportunityFocus: z.string().optional(),
  targetLeadCount: z.number().int().min(0).default(0),
});
export type CampaignInput = z.infer<typeof campaignInputSchema>;

export const leadCreateSchema = z.object({
  company: companyInputSchema,
  campaignId: z.string().optional(),
});
export type LeadCreateInput = z.infer<typeof leadCreateSchema>;

export const LEAD_STATUSES = [
  "NEW",
  "QUALIFIED",
  "RESEARCHING",
  "OPPORTUNITY",
  "OUTREACH",
  "REPLIED",
  "QUALIFIED_CONVERSATION",
  "MEETING",
  "PROPOSAL",
  "NEGOTIATION",
  "WON",
  "LOST",
] as const;

export const leadStatusUpdateSchema = z.object({
  status: z.enum(LEAD_STATUSES),
});

export const leadBulkStatusUpdateSchema = z.object({
  leadIds: z.array(z.string().min(1)).min(1),
  status: z.enum(LEAD_STATUSES),
});
