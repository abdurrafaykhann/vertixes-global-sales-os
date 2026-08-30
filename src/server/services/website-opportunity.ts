import { db } from "@/server/db";
import type { WebsiteOpportunityTier } from "@prisma/client";

// Score cut points against WebsiteAudit.overallScore (0-100, higher is
// better). No website on file — or one that couldn't be reached/scored
// — is always HIGH, since a missing/broken site is itself the clearest
// possible opportunity signal.
const HIGH_BELOW = 40;
const MEDIUM_BELOW = 65;
const LOW_BELOW = 85;

function tierForScore(score: number | null): WebsiteOpportunityTier {
  if (score == null) return "HIGH";
  if (score < HIGH_BELOW) return "HIGH";
  if (score < MEDIUM_BELOW) return "MEDIUM";
  if (score < LOW_BELOW) return "LOW";
  return "NONE";
}

/**
 * Deterministic (no AI) — computed from real signals only: whether a
 * website is on file, and the most recent WebsiteAudit.overallScore.
 * Synced onto every Lead for the company so it shows up in the Leads
 * table and filters the same way aiOpportunityScore does. Called after
 * every research run (see research.ts) so it always reflects current
 * data.
 */
export async function computeWebsiteOpportunity(companyId: string): Promise<WebsiteOpportunityTier> {
  const company = await db.company.findUnique({ where: { id: companyId } });
  if (!company) throw new Error("Company not found");

  const tier: WebsiteOpportunityTier = company.website
    ? tierForScore(
        (await db.websiteAudit.findFirst({ where: { companyId }, orderBy: { createdAt: "desc" } }))
          ?.overallScore ?? null,
      )
    : "HIGH";

  await db.lead.updateMany({ where: { companyId }, data: { websiteOpportunityTier: tier } });

  return tier;
}
