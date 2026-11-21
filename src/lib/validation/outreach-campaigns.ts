import { z } from "zod";

export const LEAD_STATUS_VALUES = [
  "NEW", "QUALIFIED", "RESEARCHING", "OPPORTUNITY", "OUTREACH", "REPLIED",
  "QUALIFIED_CONVERSATION", "MEETING", "PROPOSAL", "NEGOTIATION", "WON", "LOST",
] as const;

/** Who a campaign targets. Everything is optional; the defaults are conservative. */
export const audienceSchema = z.object({
  /** Only leads that came from this discovery campaign. */
  leadCampaignId: z.string().min(1).optional(),
  /** Only leads scoring at least this (0-100). */
  minLeadScore: z.number().int().min(0).max(100).optional(),
  /** Lead statuses to include. Defaults to ones that haven't been contacted yet. */
  statuses: z.array(z.enum(LEAD_STATUS_VALUES)).min(1).optional(),
});
export type Audience = z.infer<typeof audienceSchema>;

/** Statuses that mean "not yet contacted"; the default audience. */
export const DEFAULT_AUDIENCE_STATUSES = ["NEW", "QUALIFIED", "RESEARCHING", "OPPORTUNITY"] as const;

export const stepSchema = z.object({
  stepIndex: z.number().int().min(0).max(5),
  dayOffset: z.number().int().min(0).max(90),
  approvalMode: z.enum(["REVIEW_EACH", "PRE_APPROVED_TEMPLATE"]),
  subjectTemplate: z.string().max(300).nullish(),
  bodyTemplate: z.string().max(5000).nullish(),
});

export const campaignInputSchema = z.object({
  name: z.string().trim().min(1, "Give the campaign a name.").max(120),
  audience: audienceSchema,
  timezone: z.string().min(1),
  sendDays: z.array(z.number().int().min(0).max(6)).min(1),
  windowStartHour: z.number().int().min(0).max(23),
  windowEndHour: z.number().int().min(1).max(24),
  dailyCap: z.number().int().min(1).max(500),
  steps: z.array(stepSchema).min(1).max(6),
});
export type CampaignInput = z.infer<typeof campaignInputSchema>;
