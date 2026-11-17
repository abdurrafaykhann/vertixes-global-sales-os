import { db } from "@/server/db";
import type { Prisma } from "@prisma/client";

/**
 * Recovery sweep, run on every maintenance heartbeat. A durable workflow normally drives a job to the
 * end by itself, but its worker can still be lost (process killed, redeploy at the wrong moment, a
 * start request that never landed). This finds work that has gone quiet and starts a fresh driver.
 *
 * It is deliberately blunt and safe: the engines are idempotent and protected by leases, so restarting
 * a driver for work that is in fact still progressing just yields "busy" and waits. Work that holds a
 * live lease is never touched.
 */

/** Quiet this long with no live lease = the driver is presumed gone. Longer than any single stage. */
export const DEFAULT_STALL_AFTER_MS = 10 * 60 * 1000;
/** A research run quiet for this long is given up on (the retry/cap logic then takes over). */
export const DEFAULT_ABANDON_RESEARCH_AFTER_MS = 60 * 60 * 1000;

export interface RecoveryDeps {
  startJobRunner: (jobId: string) => Promise<void>;
  startResearchRunner: (runId: string) => Promise<void>;
  now?: Date;
}

export interface RecoveryOptions {
  stallAfterMs?: number;
  abandonResearchAfterMs?: number;
}

export interface RecoverySummary {
  restartedJobs: string[];
  restartedResearch: string[];
  abandonedResearch: string[];
  errors: string[];
}

export async function recoverStuckWork(deps: RecoveryDeps, options: RecoveryOptions = {}): Promise<RecoverySummary> {
  const now = deps.now ?? new Date();
  const stallCutoff = new Date(now.getTime() - (options.stallAfterMs ?? DEFAULT_STALL_AFTER_MS));
  const abandonCutoff = new Date(now.getTime() - (options.abandonResearchAfterMs ?? DEFAULT_ABANDON_RESEARCH_AFTER_MS));
  const summary: RecoverySummary = { restartedJobs: [], restartedResearch: [], abandonedResearch: [], errors: [] };

  const leaseFree: Prisma.BackgroundJobWhereInput = { OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }] };

  // Bulk jobs: active, no live lease, and no tick for a while (or never ticked and old enough).
  const jobs = await db.backgroundJob.findMany({
    where: {
      status: { in: ["QUEUED", "RUNNING"] },
      AND: [leaseFree, { OR: [{ lastTickAt: { lt: stallCutoff } }, { lastTickAt: null, createdAt: { lt: stallCutoff } }] }],
    },
    select: { id: true },
  });
  for (const job of jobs) {
    try {
      await deps.startJobRunner(job.id);
      summary.restartedJobs.push(job.id);
    } catch (err) {
      summary.errors.push(`job ${job.id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // Research runs: same idea, with a point past which we stop trying.
  const runs = await db.workflowRun.findMany({
    where: {
      workflowType: "COMPANY_RESEARCH",
      status: { in: ["QUEUED", "RUNNING"] },
      updatedAt: { lt: stallCutoff },
      OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }],
    },
    select: { id: true, leadId: true, updatedAt: true },
  });
  for (const run of runs) {
    try {
      if (run.updatedAt < abandonCutoff) {
        await db.workflowRun.update({
          where: { id: run.id },
          data: { status: "FAILED", errorMessage: "Abandoned — no progress for over an hour.", finishedAt: now, leaseUntil: null },
        });
        if (run.leadId) await db.lead.update({ where: { id: run.leadId }, data: { researchStatus: "FAILED" } });
        summary.abandonedResearch.push(run.id);
      } else {
        await deps.startResearchRunner(run.id);
        summary.restartedResearch.push(run.id);
      }
    } catch (err) {
      summary.errors.push(`research ${run.id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return summary;
}
