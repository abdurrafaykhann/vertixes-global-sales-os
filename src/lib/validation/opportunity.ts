import { z } from "zod";

const weightsSchema = z.object({
  businessFit: z.number().min(0).max(100),
  problemSeverity: z.number().min(0).max(100),
  solutionFit: z.number().min(0).max(100),
  budgetPotential: z.number().min(0).max(100),
  evidenceConfidence: z.number().min(0).max(100),
  contactability: z.number().min(0).max(100),
});

const tiersSchema = z.object({
  medium: z.number().min(0).max(100),
  high: z.number().min(0).max(100),
  veryHigh: z.number().min(0).max(100),
});

export const opportunityScoringConfigSchema = z
  .object({ weights: weightsSchema, tiers: tiersSchema })
  .refine(
    (v) => Object.values(v.weights).reduce((a, b) => a + b, 0) === 100,
    { message: "Weights must sum to exactly 100.", path: ["weights"] },
  )
  .refine((v) => v.tiers.medium < v.tiers.high && v.tiers.high < v.tiers.veryHigh, {
    message: "Tier thresholds must be strictly increasing (medium < high < veryHigh).",
    path: ["tiers"],
  });
