import { db } from "@/server/db";
import type { BackgroundJobKind, Prisma } from "@prisma/client";
import { start } from "workflow/api";
import { bulkJobWorkflow, DEFAULT_MAX_TICKS_PER_RUN } from "@/workflows/bulk-job";

/**
 * Why this exists: a bulk action over many leads (e.g. "qualify and research all 99 leads") cannot
 * run inside one HTTP request on serverless. A BackgroundJob row records the work and its progress
 * (the read model the Jobs page polls); a durable workflow (src/workflows/bulk-job.ts) drives it one
 * lease-protected tick at a time (background-job-tick.ts). Progress survives crashes and redeploys,
 * keeps going with every browser tab closed, and a stalled job is restarted by the maintenance sweep
 * (job-recovery.ts).
 */

/** Starts (or restarts) the durable runner for a job. Safe to call more than once for the same job. */
export async function startBulkJobRunner(jobId: string): Promise<void> {
  const maxTicks = Number(process.env.BULK_JOB_MAX_TICKS) || DEFAULT_MAX_TICKS_PER_RUN;
  await start(bulkJobWorkflow, [jobId, maxTicks]);
}

export async function createBackgroundJob(kind: BackgroundJobKind, leadIds: string[], createdById?: string) {
  const job = await db.backgroundJob.create({
    data: { kind, leadIds: leadIds as unknown as Prisma.InputJsonValue, totalCount: leadIds.length, createdById },
  });

  try {
    await startBulkJobRunner(job.id);
  } catch (err) {
    // The job is safely recorded; the maintenance sweep will start it. Say so rather than show a silent "queued".
    console.error(`Could not start the runner for background job ${job.id}:`, err);
    await db.backgroundJob.update({
      where: { id: job.id },
      data: { errorMessage: "The background runner hasn't started yet — it will be retried automatically." },
    });
  }
  return job;
}

function estimateEtaSeconds(job: {
  status: string;
  totalCount: number;
  processedCount: number;
  avgMsPerLead: number | null;
}): number | null {
  if (job.status === "COMPLETED" || job.status === "FAILED") return 0;
  if (!job.avgMsPerLead) return null;
  const remaining = job.totalCount - job.processedCount;
  return Math.round((remaining * job.avgMsPerLead) / 1000);
}

export async function getBackgroundJob(id: string) {
  const job = await db.backgroundJob.findUnique({ where: { id } });
  if (!job) return null;
  return { ...job, etaSeconds: estimateEtaSeconds(job) };
}

export async function listBackgroundJobs(limit = 20) {
  const jobs = await db.backgroundJob.findMany({ orderBy: { createdAt: "desc" }, take: limit });
  return jobs.map((job) => ({ ...job, etaSeconds: estimateEtaSeconds(job) }));
}

/**
 * Stops a job in place — e.g. an accidental duplicate run competing for the same free-tier AI rate
 * limits. Reuses FAILED rather than adding a CANCELLED status: the tick engine treats any status other
 * than QUEUED/RUNNING as finished, so the runner stops, every lead already processed keeps its result,
 * and only the leads not yet reached are left undone. A tick already in flight finishes its stage but
 * cannot overwrite the cancellation (its final write requires status RUNNING).
 */
export async function cancelBackgroundJob(id: string) {
  const job = await db.backgroundJob.findUnique({ where: { id } });
  if (!job || job.status === "COMPLETED" || job.status === "FAILED") return job;

  return db.backgroundJob.update({
    where: { id },
    data: { status: "FAILED", errorMessage: "Cancelled by user.", completedAt: new Date() },
  });
}
