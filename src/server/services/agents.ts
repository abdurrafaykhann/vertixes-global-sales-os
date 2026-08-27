import { db } from "@/server/db";
import type { AgentInput } from "@/lib/validation/agents";
import type { AgentStatus } from "@prisma/client";

export async function listAgents(includeArchived = true) {
  return db.agent.findMany({
    where: includeArchived ? undefined : { status: { not: "ARCHIVED" } },
    orderBy: { createdAt: "desc" },
    include: { caseStudies: { include: { caseStudy: true } } },
  });
}

export async function getAgent(id: string) {
  return db.agent.findUnique({
    where: { id },
    include: { caseStudies: { include: { caseStudy: true } } },
  });
}

export async function getAgentBySlug(slug: string) {
  return db.agent.findUnique({ where: { slug } });
}

export async function createAgent(input: AgentInput) {
  return db.agent.create({ data: input });
}

export async function updateAgent(id: string, input: Partial<AgentInput>) {
  return db.agent.update({ where: { id }, data: input });
}

export async function setAgentStatus(id: string, status: AgentStatus) {
  return db.agent.update({ where: { id }, data: { status } });
}

export async function duplicateAgent(id: string) {
  const original = await db.agent.findUnique({ where: { id } });
  if (!original) return null;

  let slug = `${original.slug}-copy`;
  let n = 2;
  while (await db.agent.findUnique({ where: { slug } })) {
    slug = `${original.slug}-copy-${n}`;
    n++;
  }

  return db.agent.create({
    data: {
      name: `${original.name} (Copy)`,
      slug,
      description: original.description,
      category: original.category,
      capabilities: original.capabilities,
      problemsSolved: original.problemsSolved,
      industries: original.industries,
      integrations: original.integrations,
      inputRequirements: original.inputRequirements,
      output: original.output,
      deploymentRequirements: original.deploymentRequirements,
      estImplementationDays: original.estImplementationDays,
      setupPrice: original.setupPrice,
      monthlyPrice: original.monthlyPrice,
      status: "DRAFT",
      demoUrl: original.demoUrl,
      documentationUrl: original.documentationUrl,
      n8nWorkflowId: original.n8nWorkflowId,
      tags: original.tags,
    },
  });
}
