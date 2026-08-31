import { db } from "@/server/db";

export type QueuePriority = "HIGH" | "MEDIUM" | "LOW";
export type QueueAction = "RESEARCH_MORE" | "GENERATE_EMAIL" | "REVIEW" | "FOLLOW_UP";

export interface QueueEntry {
  opportunityId: string;
  leadId: string | null;
  companyId: string;
  companyName: string;
  priorityScore: number;
  priority: QueuePriority;
  whyNow: string;
  recommendedAction: QueueAction;
  outreachStatus: string | null;
}

// No AI here — deterministic, matching the philosophy already
// established in opportunity-engine.ts (a weighted score computed
// from real data, never a second AI opinion). See
// docs/workflows.md §Outreach queue.
function priorityLabel(score: number): QueuePriority {
  if (score >= 70) return "HIGH";
  if (score >= 45) return "MEDIUM";
  return "LOW";
}

const RELEVANCE_SCORE: Record<string, number> = { DECISION_MAKER: 100, TEAM_MEMBER: 55, UNKNOWN: 30 };

/**
 * Prioritizes real Opportunities using Opportunity Score + Evidence
 * Confidence + Decision-Maker Relevance + Vertixes Fit (solution
 * match strength) + Urgency (how fresh the research is — a signal
 * found last week is more actionable than one found months ago).
 */
export async function getOutreachQueue(): Promise<QueueEntry[]> {
  const opportunities = await db.opportunity.findMany({
    include: {
      company: { include: { contacts: true } },
      lead: true,
      primarySolutionMatch: true,
      researchReport: { include: { problems: { orderBy: { confidence: "desc" }, take: 1 } } },
      outreach: { include: { followUps: true } },
    },
    orderBy: { totalScore: "desc" },
    take: 150,
  });

  const now = Date.now();

  return opportunities
    .filter((o) => o.outreach?.status !== "SENT" && o.outreach?.status !== "REJECTED")
    .map((o) => {
      const contact = o.company.contacts.find((c) => c.email) ?? o.company.contacts[0];
      const relevanceScore = RELEVANCE_SCORE[contact?.seniority ?? "UNKNOWN"];
      const solutionFitScore = o.primarySolutionMatch?.matchScore ?? o.solutionFitScore;
      const ageDays = (now - o.researchReport.createdAt.getTime()) / (1000 * 60 * 60 * 24);
      const urgencyScore = ageDays <= 3 ? 100 : ageDays <= 14 ? 70 : ageDays <= 30 ? 40 : 15;

      const priorityScore = Math.round(
        o.totalScore * 0.35 + o.evidenceConfidenceScore * 0.2 + relevanceScore * 0.2 + solutionFitScore * 0.15 + urgencyScore * 0.1,
      );

      const topProblem = o.researchReport.problems[0]?.statement;
      const whyNow = topProblem
        ? `${topProblem}${contact?.seniority === "DECISION_MAKER" ? ` — and ${contact.name} is a real decision-maker on file.` : ""}`
        : `Opportunity scored ${o.totalScore}/100 (${o.tier.replace("_", " ")}), no confirmed problem on file yet.`;

      const dueFollowUp = o.outreach?.followUps.find((f) => f.status === "SCHEDULED" && f.scheduledFor <= new Date());

      const recommendedAction: QueueAction = !contact?.email
        ? "RESEARCH_MORE"
        : !o.outreach
          ? "GENERATE_EMAIL"
          : o.outreach.status === "PENDING_APPROVAL" || o.outreach.status === "APPROVED" || o.outreach.status === "FAILED"
            ? "REVIEW"
            : dueFollowUp
              ? "FOLLOW_UP"
              : "REVIEW";

      return {
        opportunityId: o.id,
        leadId: o.leadId,
        companyId: o.companyId,
        companyName: o.company.name,
        priorityScore,
        priority: priorityLabel(priorityScore),
        whyNow,
        recommendedAction,
        outreachStatus: o.outreach?.status ?? null,
      };
    })
    .sort((a, b) => b.priorityScore - a.priorityScore);
}
