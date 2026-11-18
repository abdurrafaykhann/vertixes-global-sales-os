import { failDiscoveryStep, importStep, searchStep } from "./steps/discovery-steps";

/**
 * Durable lead discovery for a campaign: search (retried on transient provider errors) then import.
 * The DiscoveryJob row is the read model the campaign page shows; this only moves it forward and, on
 * failure, records the real reason on it.
 */
export async function discoveryWorkflow(jobId: string, campaignId: string | null) {
  "use workflow";
  try {
    const outcome = await searchStep(jobId);
    await importStep(jobId, campaignId, outcome);
    return { jobId, status: "done" as const, found: outcome.candidates.length };
  } catch (err) {
    await failDiscoveryStep(jobId, err instanceof Error ? err.message : String(err));
    return { jobId, status: "failed" as const, found: 0 };
  }
}
