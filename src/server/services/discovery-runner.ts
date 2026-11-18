import { db } from "@/server/db";
import type { LeadProvider, LeadSearchResult } from "@/server/providers/lead-provider";
import { LeadProviderNotConfiguredError } from "@/server/providers/lead-provider";
import { getLeadProviders } from "@/server/providers/get-lead-provider";
import {
  OsmLocationNotFoundError,
  OsmLocationTooLargeError,
  OsmUnsupportedIndustryError,
} from "@/server/providers/osm-provider";
import type { DiscoveryCandidate } from "@/lib/validation/discovery";
import { ingestDiscoveryBatch, upsertJobStatus, type IngestBatchResult } from "./discovery-jobs";

/**
 * The engine behind a discovery run. Pure orchestration over the LeadProvider interface and the shared
 * ingestion path, with the providers injectable so the fallback rules are testable. A durable workflow
 * (src/workflows/discovery.ts) calls these as separate, retried steps.
 */

export interface DiscoveryTarget {
  industry: string;
  location: string;
  companySize?: string | null;
  numberOfLeads?: number;
}

export interface SearchOutcome {
  provider: string;
  candidates: DiscoveryCandidate[];
  /** Human-readable notes about fallbacks ("google_places failed: …"), shown in the job's statistics. */
  notes: string[];
}

/** Errors the user has to fix (bad industry/location); retrying them would only repeat the failure. */
export function isPermanentDiscoveryError(err: unknown): boolean {
  return (
    err instanceof OsmUnsupportedIndustryError ||
    err instanceof OsmLocationNotFoundError ||
    err instanceof OsmLocationTooLargeError ||
    err instanceof LeadProviderNotConfiguredError
  );
}

function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function toCandidate(r: LeadSearchResult, provider: string, industry: string): DiscoveryCandidate {
  return {
    companyName: r.company.name,
    website: r.company.website ?? null,
    industry: r.company.industry ?? industry,
    location: r.company.location ?? null,
    contactName: r.contact?.name ?? null,
    email: r.contact?.email ?? null,
    phone: r.contact?.phone ?? null,
    source: r.company.source ?? provider,
    sourceProvider: provider,
    sourceRecordId: r.sourceUrl ?? null,
  };
}

/**
 * Searches the providers in preference order (Google Places when configured, then free OpenStreetMap).
 * A provider that errors falls through to the next; the first with results wins. A permanent, user-fixable
 * error stops immediately. If every provider failed, the last failure is raised so the job shows a real
 * reason; if at least one searched successfully and found nothing, that is a valid empty result.
 */
export async function searchProviders(target: DiscoveryTarget, providers: LeadProvider[]): Promise<SearchOutcome> {
  const notes: string[] = [];
  let lastError: unknown = null;
  let searchedOk = false;
  let lastProvider = providers[0]?.name ?? "none";

  for (const provider of providers) {
    lastProvider = provider.name;
    try {
      const results = await provider.search({
        industry: target.industry,
        location: target.location,
        companySizeRange: target.companySize ?? undefined,
        limit: target.numberOfLeads || 10,
      });
      searchedOk = true;
      if (results.length > 0) {
        return { provider: provider.name, candidates: results.map((r) => toCandidate(r, provider.name, target.industry)), notes };
      }
      notes.push(`${provider.name} found no matches.`);
    } catch (err) {
      if (isPermanentDiscoveryError(err)) throw err;
      notes.push(`${provider.name} failed: ${errMsg(err)}`);
      lastError = err;
    }
  }

  if (!searchedOk && lastError) throw lastError;
  return { provider: lastProvider, candidates: [], notes };
}

function readTarget(raw: unknown): DiscoveryTarget {
  const t = (raw ?? {}) as Partial<DiscoveryTarget>;
  if (!t.industry || !t.location) throw new Error("This discovery job has no industry or location to search for.");
  return { industry: t.industry, location: t.location, companySize: t.companySize ?? null, numberOfLeads: t.numberOfLeads };
}

/** Step 1: find candidates. Marks the job SEARCHING. */
export async function runDiscoverySearch(jobId: string, providers: LeadProvider[] = getLeadProviders()): Promise<SearchOutcome> {
  const job = await db.discoveryJob.findUnique({ where: { externalJobId: jobId } });
  if (!job) throw new Error("Discovery job not found.");
  const target = readTarget(job.target);
  await upsertJobStatus({ jobId, status: "SEARCHING", stage: "Searching" });
  return searchProviders(target, providers);
}

/** Step 2: import the candidates through the shared ingestion path (with on-page contact scraping). */
export async function completeDiscovery(
  jobId: string,
  campaignId: string | null,
  outcome: SearchOutcome,
): Promise<IngestBatchResult> {
  await upsertJobStatus({ jobId, status: "COLLECTING_RESULTS", stage: "Importing and checking contact details" });
  const result = await ingestDiscoveryBatch({
    jobId,
    campaignId,
    sourceProvider: outcome.provider,
    candidates: outcome.candidates,
  });

  const imported = result.imported + result.updated;
  await upsertJobStatus({
    jobId,
    status: result.errors.length > 0 && imported > 0 ? "PARTIAL" : "COMPLETED",
    stage: "Done",
    statistics: {
      provider: outcome.provider,
      found: outcome.candidates.length,
      imported: result.imported,
      duplicates: result.duplicates,
      updated: result.updated,
      filtered: result.filtered,
      invalid: result.invalid,
      notes: outcome.notes,
    },
  });
  await db.discoveryJob.update({ where: { externalJobId: jobId }, data: { sourceProvider: outcome.provider } });
  return result;
}

/** Records why a discovery run failed so the campaign shows the real reason. */
export async function failDiscovery(jobId: string, message: string): Promise<void> {
  await upsertJobStatus({ jobId, status: "FAILED", stage: "Failed", error: message });
}
