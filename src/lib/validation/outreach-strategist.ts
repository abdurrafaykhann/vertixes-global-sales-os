import { z } from "zod";

// --- Outreach Strategist — the "why are we contacting this person"
// artifact, produced before any email is written. See
// docs/workflows.md §Outreach Strategist. ---

export const relevanceLevelSchema = z.enum(["HIGH", "MEDIUM", "LOW"]);

export const strategistResultSchema = z.object({
  signal: z.string().min(1),
  evidenceStatement: z.string().min(1),
  evidenceSourceUrl: z.string().nullable(),
  opportunitySummary: z.string().min(1),
  vertixesSolution: z.string().min(1),
  additionalCapabilities: z.array(z.string().min(1)).max(3),
  decisionMakerRelevance: relevanceLevelSchema,
  outreachAngle: z.string().min(1),
  cta: z.string().min(1),
  confidence: z.number().int().min(0).max(100),
});
export type StrategistResult = z.infer<typeof strategistResultSchema>;

// --- Multi-angle variant generation + internal scoring/selection ---

export const outreachAngleSchema = z.enum(["OPPORTUNITY", "PROBLEM", "INSIGHT"]);
export const outreachFrameworkSchema = z.enum([
  "OBSERVATION",
  "QUESTION",
  "AI_RETROFIT",
  "WEBSITE_DIGITAL",
  "HIRING_SIGNAL",
]);

export const outreachVariantResultSchema = z.object({
  angle: outreachAngleSchema,
  framework: outreachFrameworkSchema,
  subject: z.string().min(1),
  body: z.string().min(1),
  citedFactIndexes: z.array(z.number().int().min(0)),
  score: z.number().int().min(0).max(100),
  scoreReasoning: z.string().min(1),
});
export type OutreachVariantResult = z.infer<typeof outreachVariantResultSchema>;

export const variantGenerationResultSchema = z.object({
  variants: z.array(outreachVariantResultSchema).min(1).max(3),
  selectedIndex: z.number().int().min(0),
  subjectCandidates: z.array(z.string().min(1)).min(1).max(5),
});
export type VariantGenerationResult = z.infer<typeof variantGenerationResultSchema>;

// --- Outreach Quality Control ---

export const qcDimensionSchema = z.object({
  ok: z.boolean(),
  note: z.string(),
});

export const qcResultSchema = z.object({
  passed: z.boolean(),
  dimensions: z.object({
    evidence: qcDimensionSchema,
    relevance: qcDimensionSchema,
    personalization: qcDimensionSchema,
    opportunity: qcDimensionSchema,
    vertixesFit: qcDimensionSchema,
    naturalness: qcDimensionSchema,
    brevity: qcDimensionSchema,
    cta: qcDimensionSchema,
    hype: qcDimensionSchema,
    fabrication: qcDimensionSchema,
    spamRisk: qcDimensionSchema,
    repetition: qcDimensionSchema,
  }),
  reasons: z.array(z.string()),
});
export type QcResult = z.infer<typeof qcResultSchema>;
