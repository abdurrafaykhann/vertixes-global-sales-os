import type { LeadStatus } from "@prisma/client";
import { db } from "@/server/db";
import { DEFAULT_AUDIENCE_STATUSES, type Audience } from "@/lib/validation/outreach-campaigns";
import { checkSuppressed } from "../suppression";

/**
 * Who a campaign would contact, and, just as important, who it would NOT and why. Every exclusion has a
 * plain-language reason so the audience preview never silently drops anyone.
 */

export type ExclusionReason =
  | "ALREADY_CONTACTED"
  | "IN_ANOTHER_CAMPAIGN"
  | "NO_EMAIL"
  | "EMAIL_UNDELIVERABLE"
  | "SUPPRESSED"
  | "UNSUBSCRIBED"
  | "NO_OPPORTUNITY";

export const EXCLUSION_TEXT: Record<ExclusionReason, string> = {
  ALREADY_CONTACTED: "Already emailed",
  IN_ANOTHER_CAMPAIGN: "Already in another campaign",
  NO_EMAIL: "No email address on file",
  EMAIL_UNDELIVERABLE: "Email domain can't receive mail",
  SUPPRESSED: "On the do-not-contact list",
  UNSUBSCRIBED: "Company has unsubscribed",
  NO_OPPORTUNITY: "Not researched yet (needs a researched opportunity to write the first email)",
};

export interface AudienceMember {
  leadId: string;
  companyName: string;
  email: string;
  opportunityId: string;
}

export interface AudienceExclusion {
  leadId: string;
  companyName: string;
  reason: ExclusionReason;
}

export interface AudiencePreview {
  eligible: AudienceMember[];
  excluded: AudienceExclusion[];
  /** Capped at this many leads examined; true when more matched than were examined. */
  truncated: boolean;
}

const MAX_EXAMINED = 500;

export async function previewAudience(audience: Audience, opts: { excludeCampaignId?: string } = {}): Promise<AudiencePreview> {
  const statuses = (audience.statuses ?? DEFAULT_AUDIENCE_STATUSES) as LeadStatus[];
  const leads = await db.lead.findMany({
    where: {
      status: { in: statuses },
      ...(audience.leadCampaignId ? { campaignId: audience.leadCampaignId } : {}),
      ...(audience.minLeadScore != null ? { leadScore: { gte: audience.minLeadScore } } : {}),
    },
    orderBy: [{ leadScore: { sort: "desc", nulls: "last" } }, { createdAt: "asc" }],
    take: MAX_EXAMINED + 1,
    include: {
      company: { include: { contacts: true } },
      outreaches: { select: { status: true, campaignId: true } },
      opportunities: { orderBy: { createdAt: "desc" }, take: 1, select: { id: true } },
    },
  });
  const truncated = leads.length > MAX_EXAMINED;

  // One query for every unsubscribe among these companies, rather than one per lead.
  const companyIds = [...new Set(leads.map((l) => l.companyId))];
  const unsubscribed = new Set(
    (
      await db.message.findMany({
        where: { intent: "UNSUBSCRIBE", conversation: { companyId: { in: companyIds } } },
        select: { conversation: { select: { companyId: true } } },
      })
    ).map((m) => m.conversation.companyId),
  );

  const eligible: AudienceMember[] = [];
  const excluded: AudienceExclusion[] = [];

  for (const lead of leads.slice(0, MAX_EXAMINED)) {
    const companyName = lead.company.name;
    const out = (reason: ExclusionReason) => excluded.push({ leadId: lead.id, companyName, reason });

    if (lead.outreaches.some((o) => o.status === "SENT")) { out("ALREADY_CONTACTED"); continue; }
    if (lead.outreaches.some((o) => o.campaignId && o.campaignId !== opts.excludeCampaignId)) { out("IN_ANOTHER_CAMPAIGN"); continue; }

    const withEmail = lead.company.contacts.filter((c) => c.email);
    if (withEmail.length === 0) { out("NO_EMAIL"); continue; }
    const deliverable = withEmail.find((c) => c.emailMxStatus !== "NO_MX" && c.emailMxStatus !== "INVALID_SYNTAX");
    if (!deliverable?.email) { out("EMAIL_UNDELIVERABLE"); continue; }
    if (unsubscribed.has(lead.companyId)) { out("UNSUBSCRIBED"); continue; }
    if (await checkSuppressed(deliverable.email)) { out("SUPPRESSED"); continue; }

    const opportunityId = lead.opportunities[0]?.id;
    if (!opportunityId) { out("NO_OPPORTUNITY"); continue; }

    eligible.push({ leadId: lead.id, companyName, email: deliverable.email, opportunityId });
  }

  return { eligible, excluded, truncated };
}
