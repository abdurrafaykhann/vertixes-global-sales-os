import { db } from "@/server/db";
import { runBackgroundJobTick, type TickOutcome } from "@/server/services/background-job-tick";

/** Runs ONE lease-protected tick of a bulk job. Idempotent: progress is re-derived from the database. */
export async function tickStep(jobId: string): Promise<TickOutcome> {
  "use step";
  return runBackgroundJobTick(jobId);
}

/** Marks a job FAILED with a reason when the runner itself gave up (a tick kept throwing). */
export async function failJobStep(jobId: string, message: string): Promise<void> {
  "use step";
  await db.backgroundJob.updateMany({
    where: { id: jobId, status: { in: ["QUEUED", "RUNNING"] } },
    data: { status: "FAILED", errorMessage: message, completedAt: new Date(), leaseUntil: null },
  });
}

/**
 * Starts a fresh run of the same job so a very long job never accumulates an unbounded event log.
 * Imported lazily: the workflow module imports this file, so a static import would be circular.
 */
export async function continueJobStep(jobId: string, maxTicks: number): Promise<void> {
  "use step";
  const [{ start }, { bulkJobWorkflow }] = await Promise.all([import("workflow/api"), import("../bulk-job")]);
  await start(bulkJobWorkflow, [jobId, maxTicks]);
}
