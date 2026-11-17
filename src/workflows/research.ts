import { sleep } from "workflow";
import { advanceResearchStep, failResearchStep } from "./steps/research-steps";

// 3 stages plus allowance for waiting out another worker's lease (6 min at 10s polls).
const MAX_ITERATIONS = 60;

/**
 * Durable driver for one company-research run. Each stage is its own step: persisted, retried on
 * unexpected errors, and resumed after a crash or redeploy. The run row (WorkflowRun) remains the
 * read model the UI polls; this workflow only moves it forward.
 */
export async function researchWorkflow(jobId: string) {
  "use workflow";
  try {
    for (let i = 0; i < MAX_ITERATIONS; i++) {
      const result = await advanceResearchStep(jobId);
      if (result === "continue") continue;
      if (result === "busy") {
        await sleep("10s");
        continue;
      }
      return { jobId, result };
    }
    await failResearchStep(jobId, "Research did not finish within the expected number of steps.");
    return { jobId, result: "failed" as const };
  } catch (err) {
    await failResearchStep(jobId, `Research crashed: ${err instanceof Error ? err.message : String(err)}`);
    return { jobId, result: "failed" as const };
  }
}
