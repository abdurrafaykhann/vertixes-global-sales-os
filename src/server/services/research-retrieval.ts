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

export async function listWorkflowRunsForLead(leadId: string) {
  return db.workflowRun.findMany({
    where: { leadId },
    orderBy: { createdAt: "desc" },
  });
}

export async function getWorkflowRunById(id: string) {
  return db.workflowRun.findUnique({ where: { id } });
}
