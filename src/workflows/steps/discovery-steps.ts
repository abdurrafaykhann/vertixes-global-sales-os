import { FatalError } from "workflow";
import type { IngestBatchResult } from "@/server/services/discovery-jobs";
import {
  completeDiscovery,
  failDiscovery,
  isPermanentDiscoveryError,
  runDiscoverySearch,
  type SearchOutcome,
} from "@/server/services/discovery-runner";

/** Finds candidates. A permanent, user-fixable error (unknown industry/location) is not retried. */
export async function searchStep(jobId: string): Promise<SearchOutcome> {
  "use step";
  try {
    return await runDiscoverySearch(jobId);
  } catch (err) {
    if (isPermanentDiscoveryError(err)) throw new FatalError(err instanceof Error ? err.message : String(err));
    throw err; // transient (a busy public server): let the step retry
  }
}

/** Imports the candidates. Ingestion de-duplicates, so a retry after a partial import is safe. */
export async function importStep(jobId: string, campaignId: string | null, outcome: SearchOutcome): Promise<IngestBatchResult> {
  "use step";
  return completeDiscovery(jobId, campaignId, outcome);
}

export async function failDiscoveryStep(jobId: string, message: string): Promise<void> {
  "use step";
  await failDiscovery(jobId, message);
}
