import { db } from "@/server/db";
import type { Prisma } from "@prisma/client";
import type { CaseStudyInput } from "@/lib/validation/agents";

export async function listCaseStudies() {
  return db.caseStudy.findMany({
    orderBy: { createdAt: "desc" },
    include: { agents: { include: { agent: true } } },
  });
}

export async function getCaseStudy(id: string) {
  return db.caseStudy.findUnique({
    where: { id },
    include: { agents: { include: { agent: true } } },
  });
}

export async function createCaseStudy(input: CaseStudyInput) {
  const { agentIds, metrics, ...rest } = input;
  return db.caseStudy.create({
    data: {
      ...rest,
      metrics: metrics as Prisma.InputJsonValue | undefined,
      agents: {
        create: agentIds.map((agentId) => ({ agentId })),
      },
    },
    include: { agents: { include: { agent: true } } },
  });
}
