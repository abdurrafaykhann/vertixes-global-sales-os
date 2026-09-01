import { db } from "@/server/db";
import type { LeadStatus, WebsiteOpportunityTier } from "@prisma/client";
import { getAIProvider } from "@/server/providers/get-ai-provider";
import { parsedCommandResultSchema, type CommandFilter } from "@/lib/validation/command";
import { startResearch } from "./research";
import { qualifyLead } from "./lead-qualification";
import { deleteLeads } from "./leads";
import { runAutoPipelineForLeads } from "./auto-pipeline";
import { logActivity } from "./activity";

const MAX_MATCHES = 50;

/**
 * Translates a free-text instruction into one of the app's existing
 * bulk actions (Research, Qualify, Delete, or the full auto-pipeline)
 * plus a real Lead filter — never a new capability the app doesn't
 * already expose elsewhere. "unsupported" is a valid, expected result:
 * the model must say so rather than fabricating an action or silently
 * no-op'ing.
 */
export async function parseCommand(instruction: string) {
  const ai = await getAIProvider();

  const systemPrompt = [
    "You translate a plain-English instruction from a sales-ops user into a structured command for a CRM.",
    "You may ONLY choose one of these actions, or \"unsupported\" if the instruction doesn't map to any of them",
    "(e.g. it asks to send emails, edit content, or anything else this system doesn't expose here) — always",
    "prefer \"unsupported\" over guessing or forcing a fit:",
    "\"research\" — run business research (website audit, problem discovery, solution matching, opportunity",
    "scoring) on matching leads that haven't been researched yet.",
    "\"qualify\" — run AI lead-qualification scoring on matching leads.",
    "\"delete\" — permanently delete matching leads. Only choose this when the instruction is unambiguously",
    "asking to delete/remove leads — never as a side effect of another action.",
    "\"auto_pipeline\" — run the FULL chain (qualify, then research, then draft an outreach email) on matching",
    "leads in one go, stopping at a reviewable draft. Choose this when the instruction describes wanting",
    "multiple stages done at once (e.g. \"qualify and research these and draft outreach\", \"do everything for",
    "these leads\"), not just one single stage.",
    "filters describe which existing leads to act on. Every filter field defaults to null, meaning \"don't",
    "filter on this dimension\" — leave a field null unless the instruction gives you a specific, concrete",
    "reason to set it. Set hasWebsite to true or false ONLY when the instruction explicitly talks about having",
    "or not having a website (e.g. \"leads with no website\" -> hasWebsite: false); if the instruction never",
    "mentions a website at all, hasWebsite MUST stay null. The same rule applies to every other field:",
    "industryContains stays null unless an industry is named, campaignNameContains stays null unless a",
    "campaign is named, status/score/tier fields stay null unless the instruction states them. Never set a",
    "field just because it seems plausible or related — an unset field means \"match all leads regardless of",
    "this dimension\", and setting one you weren't told to set will silently exclude real matches the user",
    "expects to see. explanation is one short sentence describing what will happen in plain language, written",
    "for the user to review before confirming. Respond with JSON matching the given schema only.",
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

export async function executeCommand(
  action: "research" | "qualify" | "delete" | "auto_pipeline",
  leadIds: string[],
) {
  if (action === "delete") {
    const count = await deleteLeads(leadIds);
    await logActivity({
      type: "NOTE",
      message: `AI Command Center deleted ${count} of ${leadIds.length} lead(s).`,
    });
    return { succeeded: count, failed: leadIds.length - count, total: leadIds.length };
  }

  if (action === "auto_pipeline") {
    const results = await runAutoPipelineForLeads(leadIds);
    const succeeded = results.filter((r) => r.outreachDrafted).length;
    const errors = results.filter((r) => r.error).map((r) => `${r.companyName}: ${r.error}`);
    return { succeeded, failed: results.length - succeeded, total: leadIds.length, errors };
  }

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
