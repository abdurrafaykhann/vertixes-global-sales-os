import { z } from "zod";

export const AGENT_STATUSES = ["ACTIVE", "DRAFT", "ARCHIVED"] as const;

// Base shape has no `.default()`s so `.partial()` (used for updates) never
// silently reintroduces a field the caller didn't send — see agentUpdateSchema.
const agentBaseShape = {
  name: z.string().min(1),
  slug: z
    .string()
    .min(1)
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lowercase letters, numbers, and hyphens only."),
  description: z.string().min(1),
  category: z.string().min(1),
  capabilities: z.array(z.string()),
  problemsSolved: z.array(z.string()),
  industries: z.array(z.string()),
  integrations: z.array(z.string()),
  inputRequirements: z.string().optional(),
  output: z.string().optional(),
  deploymentRequirements: z.string().optional(),
  estImplementationDays: z.number().int().min(0).optional(),
  setupPrice: z.number().int().min(0).optional(),
  monthlyPrice: z.number().int().min(0).optional(),
  status: z.enum(AGENT_STATUSES),
  demoUrl: z.string().optional(),
  documentationUrl: z.string().optional(),
  n8nWorkflowId: z.string().optional(),
  tags: z.array(z.string()),
};

export const agentInputSchema = z.object(agentBaseShape).extend({
  capabilities: z.array(z.string()).default([]),
  problemsSolved: z.array(z.string()).default([]),
  industries: z.array(z.string()).default([]),
  integrations: z.array(z.string()).default([]),
  status: z.enum(AGENT_STATUSES).default("DRAFT"),
  tags: z.array(z.string()).default([]),
});
export type AgentInput = z.infer<typeof agentInputSchema>;

export const agentUpdateSchema = z.object(agentBaseShape).partial();

export const caseStudyInputSchema = z.object({
  title: z.string().min(1),
  clientName: z.string().min(1),
  industry: z.string().min(1),
  problem: z.string().min(1),
  solution: z.string().min(1),
  implementation: z.string().optional(),
  results: z.string().min(1),
  metrics: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
  technologies: z.array(z.string()).default([]),
  approvedClaims: z.array(z.string()).default([]),
  mediaUrls: z.array(z.string()).default([]),
  agentIds: z.array(z.string()).default([]),
});
export type CaseStudyInput = z.infer<typeof caseStudyInputSchema>;
