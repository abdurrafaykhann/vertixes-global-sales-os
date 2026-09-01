import { db } from "@/server/db";
import { qualifyLead } from "./lead-qualification";
import { runResearchAndAwaitCompletion } from "./research";
import { generateOutreachDraft, OutreachQualityError, OutreachQcRejectedError } from "./outreach";
import { logActivity } from "./activity";

export interface AutoPipelineResult {
  leadId: string;
  companyName: string;
  qualified: boolean;
  researched: boolean;
  outreachDrafted: boolean;
  error: string | null;
}

/**
 * The full chain a user can trigger over a batch of leads (e.g. right
 * after a CSV import) without touching each one by hand: Qualify →
 * Research (which already chains into Problem Discovery → Solution
 * Matching → Opportunity scoring on its own) → draft Outreach. Runs
 * one lead at a time — not in parallel — to stay gentle on free-tier
 * AI rate limits and because this already means several AI calls per
 * lead; a batch of many leads is still meaningfully faster than doing
 * each stage by hand, just not simultaneous.
 *
 * Every draft this produces still stops at PENDING_APPROVAL — nothing
 * is ever auto-sent. This automates getting TO a reviewable draft, not
 * the send itself, which stays a human decision exactly as everywhere
 * else in Outreach.
 */
export async function runAutoPipelineForLeads(leadIds: string[]): Promise<AutoPipelineResult[]> {
  const results: AutoPipelineResult[] = [];

  for (const leadId of leadIds) {
    const lead = await db.lead.findUnique({ where: { id: leadId }, include: { company: true } });
    if (!lead) {
      results.push({ leadId, companyName: "(unknown)", qualified: false, researched: false, outreachDrafted: false, error: "Lead not found." });
      continue;
    }

    const result: AutoPipelineResult = {
      leadId,
      companyName: lead.company.name,
      qualified: false,
      researched: false,
      outreachDrafted: false,
      error: null,
    };

    try {
      await qualifyLead(leadId);
      result.qualified = true;
    } catch (err) {
      result.error = `Qualify failed: ${err instanceof Error ? err.message : String(err)}`;
      results.push(result);
      continue;
    }

    try {
      const research = await runResearchAndAwaitCompletion(leadId);
      if (research.status !== "COMPLETED") {
        result.error = `Research did not complete (status: ${research.status}).`;
        results.push(result);
        continue;
      }
      result.researched = true;
    } catch (err) {
      result.error = `Research failed: ${err instanceof Error ? err.message : String(err)}`;
      results.push(result);
      continue;
    }

    try {
      const opportunity = await db.opportunity.findFirst({
        where: { leadId },
        orderBy: { createdAt: "desc" },
      });
      if (!opportunity) {
        result.error = "Research completed but no opportunity was scored — nothing to draft outreach for.";
        results.push(result);
        continue;
      }
      await generateOutreachDraft(opportunity.id);
      result.outreachDrafted = true;
    } catch (err) {
      result.error =
        err instanceof OutreachQualityError || err instanceof OutreachQcRejectedError
          ? `Outreach draft failed quality control: ${err.message}`
          : `Outreach draft failed: ${err instanceof Error ? err.message : String(err)}`;
    }

    results.push(result);
  }

  const succeeded = results.filter((r) => r.outreachDrafted).length;
  await logActivity({
    type: "AUTO_PIPELINE_STARTED",
    message: `Auto-pipeline (qualify → research → draft outreach) ran on ${leadIds.length} lead(s) — ${succeeded} reached a drafted outreach.`,
  });

  return results;
}
