import { advanceResearchPipeline, markFailed, type ResearchAdvance } from "@/server/services/research";
import { db } from "@/server/db";

/** Runs ONE research stage. Idempotent: it re-derives the stage from persisted state, so a retry is safe. */
export async function advanceResearchStep(jobId: string): Promise<ResearchAdvance> {
  "use step";
  return advanceResearchPipeline(jobId);
}

/** Records a research failure the workflow could not recover from, so the run shows FAILED with a reason. */
export async function failResearchStep(jobId: string, message: string): Promise<void> {
  "use step";
  const job = await db.workflowRun.findUnique({ where: { id: jobId } });
  if (!job || job.status === "COMPLETED" || job.status === "FAILED") return;
  const company = await db.company.findUnique({ where: { id: job.companyId }, select: { name: true } });
  await markFailed(jobId, job.leadId, job.companyId, company?.name ?? "unknown company", message);
}
