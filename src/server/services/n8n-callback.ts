import { db } from "@/server/db";
import { getWorkflowRun, updateWorkflowRun } from "./workflow-runs";
import { logActivity } from "./activity";
import type { WorkflowRunCallback } from "@/lib/validation/workflow-runs";

const TERMINAL_STATUSES = new Set(["COMPLETED", "FAILED", "CANCELLED"]);

/**
 * Applies an n8n status callback to a WorkflowRun, plus the same
 * type-specific side effects the in-process executor applies (e.g.
 * research.ts syncing Lead.researchStatus + an Activity row) — so a
 * job driven externally by n8n looks identical in the CRM to one run
 * in-process. n8n owns writing the actual business data (ResearchReport,
 * etc.) directly to Postgres per docs/workflows.md §n8n integration
 * boundary; this only reacts to the status transition itself.
 */
export async function applyWorkflowRunCallback(jobId: string, input: WorkflowRunCallback) {
  const existing = await getWorkflowRun(jobId);
  if (!existing) return null;

  const isTerminal = input.status ? TERMINAL_STATUSES.has(input.status) : false;

  const job = await updateWorkflowRun(jobId, {
    status: input.status,
    currentStage: input.currentStage ?? undefined,
    progress: input.progress,
    errorMessage: input.errorMessage,
    n8nExecutionId: input.n8nExecutionId,
    ...(isTerminal ? { finishedAt: new Date() } : {}),
    ...(input.status === "RUNNING" && !existing.startedAt ? { startedAt: new Date() } : {}),
  });

  if (job.workflowType === "COMPANY_RESEARCH" && job.leadId && input.status) {
    await applyResearchSideEffects(job.id, job.leadId, job.companyId, input.status, input.errorMessage ?? null);
  }

  return job;
}

async function applyResearchSideEffects(
  jobId: string,
  leadId: string,
  companyId: string,
  status: string,
  errorMessage: string | null,
) {
  if (status === "COMPLETED") {
    await db.lead.update({ where: { id: leadId }, data: { researchStatus: "DONE" } });
    const company = await db.company.findUnique({ where: { id: companyId } });
    const report = await db.researchReport.findFirst({
      where: { companyId },
      orderBy: { createdAt: "desc" },
      include: { problems: { select: { id: true } } },
    });
    await logActivity({
      companyId,
      leadId,
      type: "RESEARCH_COMPLETED",
      message: `Research completed for ${company?.name ?? "this company"} via n8n — ${report?.problems.length ?? 0} problem(s) identified.`,
    });
  } else if (status === "FAILED") {
    await db.lead.update({ where: { id: leadId }, data: { researchStatus: "FAILED" } });
    const company = await db.company.findUnique({ where: { id: companyId } });
    await logActivity({
      companyId,
      leadId,
      type: "RESEARCH_FAILED",
      message: `Research failed for ${company?.name ?? "this company"} via n8n: ${errorMessage ?? "unknown error"} (job ${jobId}).`,
    });
  } else if (status === "RUNNING") {
    await db.lead.update({ where: { id: leadId }, data: { researchStatus: "RUNNING" } });
  }
}
