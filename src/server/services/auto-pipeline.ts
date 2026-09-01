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
 * The full chain for ONE lead: Qualify → Research (which already chains
 * into Problem Discovery → Solution Matching → Opportunity scoring on
 * its own) → draft Outreach. This is the unit of work a BackgroundJob
 * tick processes — see background-jobs.ts for why this can't run for
 * many leads inside a single request/invocation.
 *
 * Every draft this produces still stops at PENDING_APPROVAL — nothing
 * is ever auto-sent. This automates getting TO a reviewable draft, not
 * the send itself, which stays a human decision exactly as everywhere
 * else in Outreach.
 */
export async function runAutoPipelineForOneLead(leadId: string): Promise<AutoPipelineResult> {
  const lead = await db.lead.findUnique({ where: { id: leadId }, include: { company: true } });
  if (!lead) {
    return { leadId, companyName: "(unknown)", qualified: false, researched: false, outreachDrafted: false, error: "Lead not found." };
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
    return result;
  }

  try {
    const research = await runResearchAndAwaitCompletion(leadId);
    if (research.status !== "COMPLETED") {
      result.error = `Research did not complete (status: ${research.status}).`;
      return result;
    }
    result.researched = true;
  } catch (err) {
    result.error = `Research failed: ${err instanceof Error ? err.message : String(err)}`;
    return result;
  }

  try {
    const opportunity = await db.opportunity.findFirst({
      where: { leadId },
      orderBy: { createdAt: "desc" },
    });
    if (!opportunity) {
      result.error = "Research completed but no opportunity was scored — nothing to draft outreach for.";
      return result;
    }
    await generateOutreachDraft(opportunity.id);
    result.outreachDrafted = true;
  } catch (err) {
    result.error =
      err instanceof OutreachQualityError || err instanceof OutreachQcRejectedError
        ? `Outreach draft failed quality control: ${err.message}`
        : `Outreach draft failed: ${err instanceof Error ? err.message : String(err)}`;
  }

  return result;
}

/**
 * Runs the single-lead chain over a whole list, sequentially, within
 * the CURRENT invocation. Only safe for a small number of leads that
 * can genuinely finish inside one request's time budget — for anything
 * bulk (CSV imports, "do all my leads" chat commands), use
 * background-jobs.ts's createBackgroundJob("AUTO_PIPELINE", ...)
 * instead, which processes one lead per self-chained tick so it isn't
 * bounded by a single invocation's maxDuration.
 */
export async function runAutoPipelineForLeads(leadIds: string[]): Promise<AutoPipelineResult[]> {
  const results: AutoPipelineResult[] = [];
  for (const leadId of leadIds) {
    results.push(await runAutoPipelineForOneLead(leadId));
  }

  const succeeded = results.filter((r) => r.outreachDrafted).length;
  await logActivity({
    type: "AUTO_PIPELINE_STARTED",
    message: `Auto-pipeline (qualify → research → draft outreach) ran on ${leadIds.length} lead(s) — ${succeeded} reached a drafted outreach.`,
  });

  return results;
}
