import { db } from "@/server/db";
import type { LeadStatus, WebsiteOpportunityTier } from "@prisma/client";
import { getAIProvider } from "@/server/providers/get-ai-provider";
import { parsedCommandResultSchema, type CommandFilter } from "@/lib/validation/command";
import { startResearch } from "./research";
import { qualifyLead } from "./lead-qualification";
import { logActivity } from "./activity";

const MAX_MATCHES = 50;

/**
 * Translates a free-text instruction into one of the app's existing
 * bulk actions (Research, Qualify) plus a real Lead filter — never a
 * new capability the app doesn't already expose elsewhere. "unsupported"
 * is a valid, expected result: the model must say so rather than
 * fabricating an action or silently no-op'ing.
 */
export async function parseCommand(instruction: string) {
  const ai = await getAIProvider();

  const systemPrompt = [
    "You translate a plain-English instruction from a sales-ops user into a structured command for a CRM.",
    "You may ONLY choose action \"research\" (run business research on matching leads), \"qualify\" (run AI lead",
    "qualification scoring on matching leads), or \"unsupported\" if the instruction doesn't map to one of",
    "those two actions (e.g. it asks to send emails, delete data, or anything else this system doesn't expose",
    "here) — always prefer \"unsupported\" over guessing or forcing a fit. filters describe which existing",
    "leads to act on — extract EVERY filter dimension the instruction actually mentions (status, industry,",
    "campaign, score thresholds, website presence, website-opportunity tier), not just the first one you",
    "notice; leave a field null only when the instruction truly doesn't specify it — never invent a filter",
    "value not implied by the instruction. For example, \"leads with no website\" must set hasWebsite to",
    "false, not leave it null. explanation is one short sentence describing what will happen in plain",
    "language, written for the user to review before confirming. Respond with JSON matching the given schema",
    "only.",
  ].join(" ");

  const res = await ai.complete({
    task: "command.parse",
    systemPrompt,
    messages: [{ role: "user", content: instruction }],
    responseSchema: parsedCommandResultSchema,
  });

  return res.parsed!;
}

export async function resolveMatchingLeads(filters: CommandFilter) {
  const where: Record<string, unknown> = {};
  if (filters.status) where.status = filters.status as LeadStatus;
  if (filters.minLeadScore != null) where.leadScore = { gte: filters.minLeadScore };
  if (filters.minAiOpportunityScore != null) where.aiOpportunityScore = { gte: filters.minAiOpportunityScore };
  if (filters.websiteOpportunityTier) where.websiteOpportunityTier = filters.websiteOpportunityTier as WebsiteOpportunityTier;

  const companyConditions: Record<string, unknown> = {};
  if (filters.industryContains) companyConditions.industry = { contains: filters.industryContains, mode: "insensitive" };
  if (filters.hasWebsite === true) companyConditions.website = { not: null };
  if (filters.hasWebsite === false) companyConditions.website = null;
  if (Object.keys(companyConditions).length > 0) where.company = companyConditions;

  if (filters.campaignNameContains) {
    where.campaign = { name: { contains: filters.campaignNameContains, mode: "insensitive" } };
  }

  const leads = await db.lead.findMany({
    where,
    include: { company: true },
    orderBy: { createdAt: "desc" },
    take: MAX_MATCHES,
  });

  return leads;
}

export async function executeCommand(action: "research" | "qualify", leadIds: string[]) {
  const results = await Promise.allSettled(
    leadIds.map((leadId) => (action === "research" ? startResearch(leadId) : qualifyLead(leadId))),
  );

  const succeeded = results.filter((r) => r.status === "fulfilled").length;
  const failed = results.length - succeeded;

  await logActivity({
    type: "NOTE",
    message: `AI Command Center ran "${action}" on ${leadIds.length} lead(s) — ${succeeded} succeeded, ${failed} failed.`,
  });

  return { succeeded, failed, total: leadIds.length };
}
