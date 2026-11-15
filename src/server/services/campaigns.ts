import { db } from "@/server/db";
import type { CampaignInput } from "@/lib/validation/crm";
import { logActivity } from "./activity";
import { getLeadProvider } from "@/server/providers/get-lead-provider";
import { ingestLead, type IngestContactInput } from "./lead-ingestion";
import { scrapeContactInfo } from "./contact-scraper";
import { scrapedDescriptor } from "./provenance";
import { randomUUID } from "crypto";
import { after } from "next/server";

export async function listCampaigns() {
  return db.campaign.findMany({
    orderBy: { createdAt: "desc" },
    include: {
      _count: { select: { leads: true } },
      discoveryJobs: { orderBy: { createdAt: "desc" }, take: 1 },
    },
  });
}

export async function getCampaign(id: string) {
  return db.campaign.findUnique({
    where: { id },
    include: { leads: { include: { company: true } } },
  });
}

/**
 * Fires the campaign's criteria at the real n8n "Lead Discovery"
 * webhook (OpenStreetMap/Overpass — free, never fabricated) and
 * creates the DiscoveryJob row up front so the campaign shows a
 * "Discovery: RUNNING" status immediately, even before n8n's own
 * "Status: Job Started" callback lands. The webhook call itself is
 * deferred via next/server's `after()` so it runs after the response
 * is already sent — the workflow takes several seconds to complete and
 * this API route must not block on it (and, on Vercel, an unawaited
 * promise can be killed once the response is sent without `after()`).
 * Job progress and results arrive later via the existing
 * /api/job-status and /api/lead-ingestion callbacks n8n already calls.
 */
async function triggerN8nDiscovery(
  campaign: { id: string; industry: string; location: string; companySizeRange: string | null; targetLeadCount: number },
  opportunityFocus: string | undefined,
  baseUrl: string,
) {
  const jobId = `campaign_${campaign.id}_${randomUUID()}`;
  const numberOfLeads = campaign.targetLeadCount || 10;

  await db.discoveryJob.create({
    data: {
      externalJobId: jobId,
      campaignId: campaign.id,
      status: "RUNNING",
      stage: "QUEUED",
      target: {
        industry: campaign.industry,
        location: campaign.location,
        companySize: campaign.companySizeRange ?? null,
        numberOfLeads,
      },
    },
  });

  const webhookUrl = `${baseUrl.replace(/\/+$/, "")}/webhook/lead-discovery`;
  after(async () => {
    try {
      const res = await fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jobId,
          campaignId: campaign.id,
          industry: campaign.industry,
          location: campaign.location,
          companySize: campaign.companySizeRange ?? null,
          numberOfLeads,
          websiteRequired: true,
          decisionMakerRequired: false,
          emailRequired: false,
          additionalCriteria: opportunityFocus ?? null,
        }),
      });
      // fetch() only rejects on a network failure — a non-2xx response
      // (e.g. 404 if the n8n workflow isn't activated) resolves
      // normally and must be checked explicitly, or a broken webhook
      // silently leaves the job stuck at RUNNING/QUEUED forever.
      if (!res.ok) {
        const body = await res.text().catch(() => "");
        throw new Error(`n8n webhook responded ${res.status}: ${body.slice(0, 300)}`);
      }
    } catch (err) {
      await db.discoveryJob.update({
        where: { externalJobId: jobId },
        data: {
          status: "FAILED",
          errorMessage: err instanceof Error ? err.message : "Failed to reach the n8n discovery webhook.",
        },
      });
    }
  });

  return jobId;
}

/**
 * Tries the configured synchronous LeadProvider (currently: Google
 * Places, when GOOGLE_PLACES_API_KEY is set) first — better data
 * quality (real websites/phone numbers), but not free past its usage
 * cap. Only leads with a real phone or email are kept; a website-only
 * candidate is enriched via the same on-page mailto:/tel: scraper the
 * n8n/OSM path uses before that filter is applied. Returns null (not
 * an error) when the provider isn't configured or found nothing, so
 * the caller can fall back to free n8n/OSM discovery.
 */
async function trySynchronousDiscovery(campaign: { id: string; industry: string; location: string; companySizeRange: string | null; targetLeadCount: number }) {
  const provider = getLeadProvider();
  if (!provider.isConfigured()) return null;

  const results = await provider.search({
    industry: campaign.industry,
    location: campaign.location,
    companySizeRange: campaign.companySizeRange ?? undefined,
    limit: campaign.targetLeadCount || 10,
  });
  if (results.length === 0) return null;

  let discoveredCount = 0;
  let filtered = 0;

  for (const r of results) {
    let contact: IngestContactInput | undefined = r.contact;
    if ((!contact?.email && !contact?.phone) && r.company.website) {
      const scraped = await scrapeContactInfo(r.company.website);
      if (scraped.email || scraped.phone) {
        contact = {
          ...contact,
          email: contact?.email ?? scraped.email ?? undefined,
          phone: contact?.phone ?? scraped.phone ?? undefined,
          // Values read literally from the company's own page are VERIFIED, with that URL (audit F-07).
          provenance: {
            ...(scraped.email && scraped.sourceUrl ? { email: scrapedDescriptor(scraped.sourceUrl) } : {}),
            ...(scraped.phone && scraped.sourceUrl ? { phone: scrapedDescriptor(scraped.sourceUrl) } : {}),
          },
        };
      }
    }

    if (!contact?.email && !contact?.phone) {
      filtered++;
      continue;
    }

    await ingestLead({
      company: r.company,
      contact,
      campaignId: campaign.id,
      sourceType: "N8N",
      sourceName: provider.name,
    });
    discoveredCount++;
  }

  return { discoveredCount, filtered, provider: provider.name };
}

/**
 * Creates the campaign, then starts real lead discovery: a synchronous
 * provider (Google Places, when configured) first for better data
 * quality, falling back to the free n8n/OpenStreetMap workflow, falling
 * back further to "add manually" if neither is configured. If nothing
 * is configured, the campaign is still created — it simply starts with
 * zero leads — rather than fabricating results.
 */
export async function createCampaign(input: CampaignInput, createdById?: string) {
  const campaign = await db.campaign.create({
    data: { ...input, createdById },
  });

  await logActivity({
    type: "CAMPAIGN_CREATED",
    message: `Campaign "${campaign.name}" created (${campaign.industry}, ${campaign.location}).`,
  });

  try {
    const sync = await trySynchronousDiscovery(campaign);
    if (sync) {
      return {
        campaign,
        discoveryStarted: false,
        jobId: null,
        discoveredCount: sync.discoveredCount,
        discoveryError:
          sync.discoveredCount === 0
            ? `${sync.provider} found candidates but none had a real email or phone.`
            : null,
      };
    }
  } catch (err) {
    console.error(`Synchronous lead discovery failed for campaign ${campaign.id}, falling back:`, err);
  }

  const n8nBaseUrl = process.env.N8N_BASE_URL;
  if (n8nBaseUrl) {
    const jobId = await triggerN8nDiscovery(campaign, input.opportunityFocus, n8nBaseUrl);
    return { campaign, discoveryStarted: true, jobId, discoveredCount: null, discoveryError: null };
  }

  return {
    campaign,
    discoveryStarted: false,
    jobId: null,
    discoveredCount: 0,
    discoveryError:
      "No lead discovery provider is configured — add companies manually from this campaign, or configure GOOGLE_PLACES_API_KEY / N8N_BASE_URL in Settings.",
  };
}
