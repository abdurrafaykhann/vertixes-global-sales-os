import { db } from "@/server/db";
import type { Prisma } from "@prisma/client";
import type { DiscoveryCandidate } from "@/lib/validation/discovery";
import { ingestLead, buildLeadIngestionIndex, type IngestContactInput } from "./lead-ingestion";
import { scrapedDescriptor, unavailableDescriptor } from "./provenance";
import { logActivity } from "./activity";
import { scrapeContactInfo } from "./contact-scraper";

const TERMINAL_STATUSES = new Set(["COMPLETED", "PARTIAL", "FAILED"]);

export async function upsertJobStatus(input: {
  jobId: string;
  campaignId?: string | null;
  status: string;
  stage?: string | null;
  statistics?: Record<string, unknown> | null;
  error?: string | Record<string, unknown> | null;
}) {
  const errorMessage =
    typeof input.error === "string" ? input.error : input.error ? JSON.stringify(input.error) : null;

  const job = await db.discoveryJob.upsert({
    where: { externalJobId: input.jobId },
    create: {
      externalJobId: input.jobId,
      campaignId: input.campaignId ?? undefined,
      status: input.status as never,
      stage: input.stage ?? undefined,
      statistics: (input.statistics as Prisma.InputJsonValue) ?? undefined,
      errorMessage: errorMessage ?? undefined,
    },
    update: {
      campaignId: input.campaignId ?? undefined,
      status: input.status as never,
      stage: input.stage ?? undefined,
      statistics: (input.statistics as Prisma.InputJsonValue) ?? undefined,
      errorMessage: errorMessage,
    },
  });

  if (TERMINAL_STATUSES.has(input.status)) {
    await logActivity({
      type: input.status === "FAILED" ? "DISCOVERY_JOB_FAILED" : "DISCOVERY_JOB_COMPLETED",
      message:
        input.status === "FAILED"
          ? `Automated lead discovery job ${input.jobId} failed: ${errorMessage ?? "unknown error"}`
          : `Automated lead discovery job ${input.jobId} ${input.status.toLowerCase()} — ${JSON.stringify(input.statistics ?? {})}`,
    });
  }

  return job;
}

export interface IngestBatchResult {
  jobId: string;
  imported: number;
  duplicates: number;
  updated: number;
  invalid: number;
  filtered: number;
  total: number;
  errors: { index: number; company: string | null; message: string }[];
}

/**
 * When a discovery provider (OpenStreetMap) didn't supply an email or
 * phone but did supply a website, fetches that site and looks for a
 * real mailto:/tel: link on the page — never invented, never inferred
 * beyond what's literally on the page. Runs across the whole batch in
 * parallel since each fetch is independent and short-timeout.
 */
// What OUR scraper (not the external payload) found, and where. Held out-of-band so an
// external discovery payload can never assert its own provenance (audit F-07).
interface ScrapeInfo {
  sourceUrl: string;
  email: boolean;
  phone: boolean;
  /** The page was fetched and searched but had no email — recorded as "not found", not blank. */
  emailNotFound: boolean;
}
const scrapeInfo = new WeakMap<DiscoveryCandidate, ScrapeInfo>();

async function enrichMissingContacts(candidates: DiscoveryCandidate[]): Promise<DiscoveryCandidate[]> {
  return Promise.all(
    candidates.map(async (c) => {
      if ((c.email && c.phone) || !c.website) return c;
      const scraped = await scrapeContactInfo(c.website);
      if (!scraped.email && !scraped.phone) return c;
      const enriched = {
        ...c,
        email: c.email ?? scraped.email,
        phone: c.phone ?? scraped.phone,
      };
      if (scraped.sourceUrl) {
        scrapeInfo.set(enriched, {
          sourceUrl: scraped.sourceUrl,
          email: !c.email && Boolean(scraped.email),
          phone: !c.phone && Boolean(scraped.phone),
          emailNotFound: !c.email && !scraped.email && scraped.searched,
        });
      }
      return enriched;
    }),
  );
}

/**
 * Where a provider-supplied email/phone came from. A discovery payload can only ever claim
 * UNVERIFIED provider data (never VERIFIED), and only an http(s) record URL is kept as its source.
 */
function providerProvenance(c: DiscoveryCandidate, fallbackProvider?: string | null): IngestContactInput["provenance"] {
  const url = c.sourceRecordId && /^https?:\/\//i.test(c.sourceRecordId) ? c.sourceRecordId : null;
  if (!url) return undefined;
  const descriptor = {
    method: "PROVIDER_DATA" as const,
    status: "UNVERIFIED" as const,
    sourceName: c.sourceProvider ?? fallbackProvider ?? null,
    sourceUrl: url,
  };
  return { ...(c.email ? { email: descriptor } : {}), ...(c.phone ? { phone: descriptor } : {}) };
}

function provenanceFromScrape(c: DiscoveryCandidate): IngestContactInput["provenance"] {
  const info = scrapeInfo.get(c);
  if (!info) return undefined;
  return {
    ...(info.email ? { email: scrapedDescriptor(info.sourceUrl) } : {}),
    ...(info.phone ? { phone: scrapedDescriptor(info.sourceUrl) } : {}),
    ...(info.emailNotFound
      ? { email: unavailableDescriptor(info.sourceUrl, "Searched the homepage for a mailto: link; none found.") }
      : {}),
  };
}

/**
 * Processes a batch of discovery candidates through the same shared
 * ingestLead() every other lead source uses. One bad candidate is
 * caught and reported, never aborting the rest of the batch.
 */
export async function ingestDiscoveryBatch(input: {
  jobId: string;
  campaignId?: string | null;
  sourceProvider?: string | null;
  candidates: DiscoveryCandidate[];
}): Promise<IngestBatchResult> {
  const index = await buildLeadIngestionIndex();
  const candidates = await enrichMissingContacts(input.candidates);

  let imported = 0;
  let duplicates = 0;
  let updated = 0;
  let invalid = 0;
  let filtered = 0;
  const errors: IngestBatchResult["errors"] = [];

  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    const companyName = c.companyName?.trim();

    if (!companyName) {
      invalid++;
      errors.push({ index: i, company: null, message: "Missing companyName" });
      continue;
    }

    // Keep a lead if there is anything to work with: a real email or phone (from the provider or found
    // by enrichMissingContacts()), or at least a website the enrichment step can search for contacts.
    // A candidate with none of those can't be reached or researched. Not an error, just not qualified.
    if (!c.email && !c.phone && !c.website) {
      filtered++;
      continue;
    }

    try {
      const contactName = c.contactName ?? ([c.firstName, c.lastName].filter(Boolean).join(" ") || undefined);
      const result = await ingestLead({
        company: {
          name: companyName,
          website: c.website ?? undefined,
          domain: c.domain ?? undefined,
          industry: c.industry ?? undefined,
          location: c.location ?? undefined,
          sizeRange: c.companySize ?? undefined,
          description: c.description ?? undefined,
        },
        contact:
          contactName || c.email || c.phone
            ? {
                name: contactName,
                jobTitle: c.jobTitle ?? undefined,
                email: c.email ?? undefined,
                phone: c.phone ?? undefined,
                linkedinUrl: c.linkedin ?? undefined,
                // Provider-supplied values cite their source; values our scraper found override that.
                provenance: { ...providerProvenance(c, input.sourceProvider), ...provenanceFromScrape(c) },
              }
            : undefined,
        campaignId: input.campaignId ?? undefined,
        sourceType: "N8N",
        sourceName: c.sourceProvider ?? input.sourceProvider ?? undefined,
        externalId: c.sourceRecordId ?? undefined,
        duplicateStrategy: "skip",
        index,
      });

      if (result.outcome === "created") imported++;
      else if (result.outcome === "duplicate_updated") updated++;
      else duplicates++;
    } catch (err) {
      invalid++;
      errors.push({
        index: i,
        company: companyName,
        message: err instanceof Error ? err.message : "Ingestion failed for this candidate",
      });
    }
  }

  return {
    jobId: input.jobId,
    imported,
    duplicates,
    updated,
    invalid,
    filtered,
    total: input.candidates.length,
    errors,
  };
}
