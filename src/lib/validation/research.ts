import { z } from "zod";

export const startResearchSchema = z.object({
  leadId: z.string().min(1),
});

// Structured output the AI must return for research.summarize. Every
// field it can't determine should go in `unknowns` rather than being
// guessed — enforced by prompt instructions, not just this schema.
export const researchSummarySchema = z.object({
  summary: z.string(),
  businessModel: z.string(),
  services: z.string(),
  targetCustomers: z.string(),
  industryNotes: z.string(),
  observedProcesses: z.array(z.string()),
  technology: z.array(z.string()),
  customerExperience: z.string(),
  automationOpportunities: z.array(z.string()),
  unknowns: z.array(z.string()),
  researchConfidence: z.number().int().min(0).max(100),
  keyEvidenceStatements: z.array(
    z.object({
      statement: z.string(),
      sourceUrl: z.string(),
      confidence: z.number().int().min(0).max(100),
    }),
  ),
});
export type ResearchSummaryResult = z.infer<typeof researchSummarySchema>;

export const PROBLEM_CONFIDENCE_TIERS = [
  "CONFIRMED_OBSERVATION",
  "STRONG_INFERENCE",
  "WEAK_INFERENCE",
] as const;

// The AI cites evidence only by index into the list it was given — it
// cannot introduce evidence that isn't already a stored Evidence row,
// which keeps every problem traceable to something actually fetched.
export const problemDiscoverySchema = z.object({
  problems: z.array(
    z.object({
      statement: z.string(),
      whyItMatters: z.string(),
      potentialImpact: z.string(),
      confidence: z.number().int().min(0).max(100),
      confidenceTier: z.enum(PROBLEM_CONFIDENCE_TIERS),
      evidenceIndexes: z.array(z.number().int().min(0)),
    }),
  ),
});
export type ProblemDiscoveryResult = z.infer<typeof problemDiscoverySchema>;
