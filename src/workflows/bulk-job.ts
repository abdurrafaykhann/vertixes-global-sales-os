import { sleep } from "workflow";
import { continueJobStep, failJobStep, tickStep } from "./steps/bulk-job-steps";

/** Ticks per run before handing over to a fresh run. ~3 events per tick keeps the log well under replay limits. */
export const DEFAULT_MAX_TICKS_PER_RUN = 200;

/**
 * Durable driver for a bulk lead job (qualify / research / auto-pipeline). It just calls the tick
 * engine in a loop — every tick is a persisted, retried step, so progress survives crashes and
 * redeploys. Concurrency safety lives in the engine's lease, not here, so starting this twice for
 * one job (e.g. by the recovery sweep) is harmless: the second driver gets "busy" and waits.
 */
export async function bulkJobWorkflow(jobId: string, maxTicks: number = DEFAULT_MAX_TICKS_PER_RUN) {
  "use workflow";
  try {
    let ticks = 0;
    while (ticks < maxTicks) {
      ticks++;
      const outcome = await tickStep(jobId);
      if (outcome === "finished") return { jobId, ticks, status: "finished" as const };
      if (outcome === "busy") await sleep("5s");
    }
    await continueJobStep(jobId, maxTicks);
    return { jobId, ticks, status: "continued" as const };
  } catch (err) {
    await failJobStep(jobId, `Background runner stopped: ${err instanceof Error ? err.message : String(err)}`);
    return { jobId, ticks: 0, status: "failed" as const };
  }
}
