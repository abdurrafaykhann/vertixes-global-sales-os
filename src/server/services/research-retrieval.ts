import { db } from "@/server/db";

export async function getLatestResearchBundle(companyId: string) {
  const report = await db.researchReport.findFirst({
    where: { companyId },
    orderBy: { createdAt: "desc" },
    include: {
      websiteAudit: { include: { evidence: true } },
      evidence: true,
      problems: {
        orderBy: { confidence: "desc" },
        include: { evidence: { include: { evidence: true } } },
      },
      solutionMatches: {
        orderBy: { rank: "asc" },
        include: { agent: true, problem: true },
      },
      salesIntelligence: {
        include: { primaryProblem: true, secondaryProblem: true },
      },
    },
  });

  return report;
}

/** Cross-lead rollup for the /research list page — most recent report per company, newest first. */
export async function listResearchReports() {
  return db.researchReport.findMany({
    orderBy: { createdAt: "desc" },
    include: {
      company: { include: { leads: { orderBy: { createdAt: "desc" }, take: 1 } } },
      problems: { select: { id: true } },
      websiteAudit: { select: { overallScore: true } },
    },
  });
}

export async function listWorkflowRunsForLead(leadId: string) {
  return db.workflowRun.findMany({
    where: { leadId },
    orderBy: { createdAt: "desc" },
  });
}

export async function getWorkflowRunById(id: string) {
  return db.workflowRun.findUnique({ where: { id } });
}
