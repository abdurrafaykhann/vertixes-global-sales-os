import type { Prisma } from "@prisma/client";
import { db } from "@/server/db";
import { computeLeadScore, parseBreakdown, type ScoreBreakdown, type ScoreInput } from "./lead-score";

/**
 * Loads everything the pure scoring model needs (including which contact values are VERIFIED per their
 * provenance) and stores the result. `leadScore` is always the breakdown's score, so the number in lists
 * and the explanation on the lead page can never disagree.
 */
export async function scoreLead(leadId: string, opts: { ai?: ScoreInput["ai"] } = {}): Promise<ScoreBreakdown> {
  const lead = await db.lead.findUnique({
    where: { id: leadId },
    include: { campaign: true, company: { include: { contacts: true } } },
  });
  if (!lead) throw new Error("Lead not found");

  const contactIds = lead.company.contacts.map((c) => c.id);
  const facts = await db.fieldProvenance.findMany({
    where: { entityType: "Contact", entityId: { in: contactIds }, field: { in: ["email", "phone"] }, status: "VERIFIED" },
    select: { entityId: true, field: true },
  });
  const verified = (id: string, field: string) => facts.some((f) => f.entityId === id && f.field === field);

  // Keep the previous AI assessment unless a fresh one is supplied.
  const ai = opts.ai !== undefined ? opts.ai : (parseBreakdown(lead.scoreBreakdown)?.aiInput ?? null);

  const breakdown = computeLeadScore({
    company: lead.company,
    contacts: lead.company.contacts.map((c) => ({
      ...c,
      emailVerified: verified(c.id, "email"),
      phoneVerified: verified(c.id, "phone"),
    })),
    campaign: lead.campaign,
    ai,
  });

  await db.lead.update({
    where: { id: leadId },
    data: { leadScore: breakdown.score, scoreBreakdown: breakdown as unknown as Prisma.InputJsonValue, scoredAt: new Date() },
  });
  return breakdown;
}

/**
 * Recomputes the score after the underlying data changed (e.g. enrichment found an email), but ONLY for a
 * lead that has been scored before. An unscored lead stays unscored: the auto-pipeline treats "no score"
 * as "needs qualifying", and the AI component must come from an explicit Qualify.
 */
export async function rescoreIfScored(leadId: string): Promise<ScoreBreakdown | null> {
  const lead = await db.lead.findUnique({ where: { id: leadId }, select: { scoreBreakdown: true } });
  if (!lead || !parseBreakdown(lead.scoreBreakdown)) return null;
  return scoreLead(leadId);
}
