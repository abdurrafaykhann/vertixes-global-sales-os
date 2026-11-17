import { start } from "workflow/api";
import { db } from "@/server/db";
import { createResearchRun, createRetryRun, markFailed } from "./research";
import { triggerN8nWorkflow } from "./n8n-trigger";
import { researchWorkflow } from "@/workflows/research";

/**
 * Starts the durable workflow that drives a research run. Tries n8n first when it is configured and
 * a "research" webhook is wired up (same public interface either way — docs/workflows.md); otherwise,
 * and whenever n8n isn't available, the in-app workflow runs it. If neither can be started the run is
 * marked FAILED with the reason, so the UI shows a real error instead of a job stuck at "queued".
 */
async function launchResearch(jobId: string, companyId: string, website: string | null, leadId: string | null) {
  try {
    const triggered = await triggerN8nWorkflow("research", jobId, { companyId, website, leadId });
    if (triggered) return;
  } catch (err) {
    console.error(`n8n research trigger failed for job ${jobId}, using the in-app workflow:`, err);
  }

  try {
    await start(researchWorkflow, [jobId]);
  } catch (err) {
    console.error(`Could not start the research workflow for ${jobId}:`, err);
    const company = await db.company.findUnique({ where: { id: companyId }, select: { name: true } });
    await markFailed(
      jobId,
      leadId,
      companyId,
      company?.name ?? "unknown company",
      `Could not start the background runner: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

/** Creates a research run for a lead and starts it. Returns immediately; the workflow does the rest. */
export async function startResearch(leadId: string) {
  const job = await createResearchRun(leadId);
  const company = await db.company.findUnique({ where: { id: job.companyId }, select: { website: true } });
  await launchResearch(job.id, job.companyId, company?.website ?? null, job.leadId);
  return job;
}

/** Retries a previous run as a new attempt (retry count + 1) and starts it. */
export async function retryResearch(previousJobId: string) {
  const job = await createRetryRun(previousJobId);
  const company = await db.company.findUnique({ where: { id: job.companyId }, select: { website: true } });
  await launchResearch(job.id, job.companyId, company?.website ?? null, job.leadId);
  return job;
}

/** Starts a fresh driver for an existing run (used by the recovery sweep). Idempotent: the run is leased. */
export async function startResearchRunner(runId: string): Promise<void> {
  await start(researchWorkflow, [runId]);
}
