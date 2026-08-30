import { db } from "@/server/db";
import type { Prisma, ProblemConfidenceTier } from "@prisma/client";
import { logActivity } from "./activity";
import { getOpportunityScoringConfig, type OpportunityTierThresholds } from "./settings";

// LeadStatus values at or beyond OPPORTUNITY in the pipeline — an
// automatic score should never pull a lead backwards once a human (or
// a later stage) has moved it further along.
const STATUSES_NOT_TO_OVERRIDE = new Set([
  "OPPORTUNITY",
  "OUTREACH",
  "REPLIED",
  "QUALIFIED_CONVERSATION",
  "MEETING",
  "PROPOSAL",
  "NEGOTIATION",
  "WON",
  "LOST",
]);

const TIER_WEIGHT: Record<ProblemConfidenceTier, number> = {
  CONFIRMED_OBSERVATION: 1,
  STRONG_INFERENCE: 0.8,
  WEAK_INFERENCE: 0.5,
};

function clamp(n: number): number {
  return Math.max(0, Math.min(100, Math.round(n)));
}

function computeBusinessFit(
  company: { industry: string | null },
  agentIndustries: string[],
): number {
  if (!company.industry) return 30; // unknown industry — can't assess fit
  const industry = company.industry.toLowerCase();
  const servesIndustry = agentIndustries.some(
    (i) => i.toLowerCase().includes(industry) || industry.includes(i.toLowerCase()),
  );
  if (agentIndustries.length === 0) return 60; // no matched agent to compare against — neutral
  return servesIndustry ? 100 : 55;
}

function computeProblemSeverity(
  problems: { confidence: number; confidenceTier: ProblemConfidenceTier }[],
): number {
  if (problems.length === 0) return 0;
  const weighted = problems.reduce((sum, p) => sum + p.confidence * TIER_WEIGHT[p.confidenceTier], 0);
  const weightTotal = problems.reduce((sum, p) => sum + TIER_WEIGHT[p.confidenceTier], 0);
  return clamp(weighted / weightTotal);
}

// Company.sizeRange is free-text (e.g. "10-100", "50-100+"), not a
// structured number — this parses the largest integer in it as a rough
// employee-count proxy and buckets it into a budget-potential score.
function computeBudgetPotential(sizeRange: string | null): number {
  if (!sizeRange) return 40; // unknown — neutral-low, not penalized to zero
  const numbers = sizeRange.match(/\d+/g)?.map(Number) ?? [];
  if (numbers.length === 0) return 40;
  const size = Math.max(...numbers);
  if (size < 10) return 20;
  if (size < 50) return 50;
  if (size < 200) return 75;
  return 100;
}

function computeEvidenceConfidence(
  evidence: { confidence: number }[],
  researchConfidence: number | null,
): number {
  if (evidence.length > 0) {
    return clamp(evidence.reduce((sum, e) => sum + e.confidence, 0) / evidence.length);
  }
  return researchConfidence ?? 50;
}

function computeContactability(contacts: { email: string | null; phone: string | null }[]): number {
  if (contacts.length === 0) return 0;
  const hasEmail = contacts.some((c) => c.email);
  const hasPhone = contacts.some((c) => c.phone);
  if (hasEmail && hasPhone) return 100;
  if (hasEmail) return 70;
  if (hasPhone) return 50;
  return 30; // contacts exist but no way to reach them on file
}

function tierFor(totalScore: number, tiers: OpportunityTierThresholds) {
  if (totalScore >= tiers.veryHigh) return "VERY_HIGH" as const;
  if (totalScore >= tiers.high) return "HIGH" as const;
  if (totalScore >= tiers.medium) return "MEDIUM" as const;
  return "LOW" as const;
}

/**
 * Computes a deterministic, weighted Opportunity score from data the
 * Phase 4 pipeline already produced (Problem, SolutionMatch, Evidence,
 * Company, Contact) — never a second AI opinion layered on top. See
 * docs/workflows.md §Prioritization Engine — Opportunity Score.
 *
 * Idempotent-in-place: one Opportunity row per ResearchReport, upserted
 * (not versioned) each time this is called, matching the
 * ensureSolutionMatches/ensureSalesIntelligence convention elsewhere in
 * the research pipeline.
 */
export async function computeOpportunity(researchReportId: string) {
  const report = await db.researchReport.findUnique({
    where: { id: researchReportId },
    include: {
      company: { include: { contacts: true } },
      problems: true,
      evidence: true,
      solutionMatches: { orderBy: { rank: "asc" }, include: { agent: true } },
    },
  });
  if (!report) throw new Error("Research report not found");

  const lead = await db.lead.findFirst({
    where: { companyId: report.companyId },
    orderBy: { createdAt: "desc" },
  });

  const { weights, tiers } = await getOpportunityScoringConfig();
  const topMatch = report.solutionMatches[0] ?? null;

  const businessFitScore = computeBusinessFit(report.company, topMatch?.agent.industries ?? []);
  const problemSeverityScore = computeProblemSeverity(report.problems);
  const solutionFitScore = topMatch?.matchScore ?? 0;
  const budgetPotentialScore = computeBudgetPotential(report.company.sizeRange);
  const evidenceConfidenceScore = computeEvidenceConfidence(report.evidence, report.researchConfidence);
  const contactabilityScore = computeContactability(report.company.contacts);

  const totalScore = clamp(
    (businessFitScore * weights.businessFit +
      problemSeverityScore * weights.problemSeverity +
      solutionFitScore * weights.solutionFit +
      budgetPotentialScore * weights.budgetPotential +
      evidenceConfidenceScore * weights.evidenceConfidence +
      contactabilityScore * weights.contactability) /
      100,
  );

  const tier = tierFor(totalScore, tiers);

  const data = {
    companyId: report.companyId,
    leadId: lead?.id,
    businessFitScore,
    problemSeverityScore,
    solutionFitScore,
    budgetPotentialScore,
    evidenceConfidenceScore,
    contactabilityScore,
    totalScore,
    tier,
    weightsSnapshot: { weights, tiers } as unknown as Prisma.InputJsonValue,
    primarySolutionMatchId: topMatch?.id,
  };

  const opportunity = await db.opportunity.upsert({
    where: { researchReportId },
    create: { researchReportId, ...data },
    update: data,
  });

  if (lead) {
    const shouldAdvanceStatus = !STATUSES_NOT_TO_OVERRIDE.has(lead.status);
    await db.lead.update({
      where: { id: lead.id },
      data: {
        aiOpportunityScore: totalScore,
        ...(shouldAdvanceStatus ? { status: "OPPORTUNITY" as const } : {}),
      },
    });
    if (shouldAdvanceStatus) {
      await logActivity({
        companyId: report.companyId,
        leadId: lead.id,
        type: "OPPORTUNITY_IDENTIFIED",
        message: `Opportunity identified for ${report.company.name} — scored ${totalScore}/100 (${tier.replace("_", " ")}).`,
      });
    }
  }

  return opportunity;
}

export async function listOpportunities() {
  return db.opportunity.findMany({
    orderBy: { totalScore: "desc" },
    include: {
      company: true,
      lead: true,
      primarySolutionMatch: { include: { agent: true } },
      researchReport: {
        include: {
          problems: { orderBy: { confidence: "desc" }, take: 1 },
          salesIntelligence: true,
        },
      },
    },
  });
}
