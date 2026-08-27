import { z } from "zod";

// --- Solution matching (internal) ---

export const solutionMatchResultSchema = z.object({
  matches: z.array(
    z.object({
      agentSlug: z.string(),
      matchScore: z.number().int().min(0).max(100),
      reasoning: z.string(),
      relatedProblemIndexes: z.array(z.number().int().min(0)),
    }),
  ),
});
export type SolutionMatchResult = z.infer<typeof solutionMatchResultSchema>;

// --- Sales intelligence (internal-only) ---

export const salesIntelligenceResultSchema = z.object({
  opportunityScore: z.number().int().min(0).max(100),
  salesAngle: z.string(),
  primaryProblemIndex: z.number().int().min(0).nullable(),
  secondaryProblemIndex: z.number().int().min(0).nullable(),
  recommendedCta: z.string(),
  likelyObjections: z.array(z.object({ objection: z.string(), response: z.string() })),
  talkingPoints: z.array(z.string()),
  internalNotes: z.string(),
});
export type SalesIntelligenceResult = z.infer<typeof salesIntelligenceResultSchema>;

// --- Client-facing report content ---
//
// THIS SCHEMA IS THE INTERNAL/CLIENT DATA BOUNDARY. It has no field for
// confidence scores, sales angle, budget, objections, or internal
// notes — the AI generating client report content is only ever given
// this schema as its response_format, so those fields cannot leak into
// a client report even if the model tried to include them; they would
// simply be dropped by zod's `.parse()` (unknown keys are stripped by
// default) or fail validation entirely if required fields are missing.
// Never widen this schema to include internal-only data.

export const clientReportObservationSchema = z.object({
  observation: z.string(),
  whyItMatters: z.string(),
});

export const clientReportOpportunityAreaSchema = z.object({
  area: z.string(),
  potentialImprovement: z.enum(["HIGH", "MEDIUM", "LOW"]),
});

export const clientReportWebsiteReviewSchema = z.object({
  hasWebsite: z.boolean(),
  summary: z.string(),
  topIssues: z.array(z.string()),
});

export const clientReportSolutionSchema = z.object({
  name: z.string(),
  whatItDoes: z.string(),
  problemsAddressed: z.array(z.string()),
  workflowFit: z.string(),
  integrations: z.array(z.string()),
});

export const clientReportCaseStudySchema = z.object({
  problem: z.string(),
  solution: z.string(),
  approvedClaim: z.string(),
});

export const clientReportContentSchema = z.object({
  companyName: z.string(),
  reportDate: z.string(),
  executiveOverview: z.string(),
  observations: z.array(clientReportObservationSchema),
  opportunityAreas: z.array(clientReportOpportunityAreaSchema),
  websiteReview: clientReportWebsiteReviewSchema,
  recommendedSolution: clientReportSolutionSchema.nullable(),
  howItWorks: z.array(z.string()),
  caseStudy: clientReportCaseStudySchema.nullable(),
  nextStepMessage: z.string(),
  ctaLabel: z.string(),
  hasWebsiteOpportunity: z.boolean(),
  websiteOpportunityDetails: z
    .object({ issues: z.array(z.string()), whyItMatters: z.string(), recommendedDirection: z.string() })
    .nullable(),
});
export type ClientReportContent = z.infer<typeof clientReportContentSchema>;

// Used for manual edits from the dashboard — same shape, all optional.
export const clientReportContentUpdateSchema = clientReportContentSchema.partial();
