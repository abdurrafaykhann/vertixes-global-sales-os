import { z } from "zod";

// --- Outreach Agent (AI-generated draft) ---
//
// citedFactIndexes references the same numbered evidence/problem list
// given in the prompt (same convention as problemDiscoverySchema's
// evidenceIndexes and solutionMatchResultSchema's relatedProblemIndexes)
// — indexes are validated against the real list server-side, so a
// draft can't claim to cite a fact that was never actually given to it.

export const outreachDraftResultSchema = z.object({
  subject: z.string().min(1),
  body: z.string().min(1),
  citedFactIndexes: z.array(z.number().int().min(0)),
});
export type OutreachDraftResult = z.infer<typeof outreachDraftResultSchema>;

export const outreachEditSchema = z.object({
  subject: z.string().min(1).optional(),
  body: z.string().min(1).optional(),
});
export type OutreachEditInput = z.infer<typeof outreachEditSchema>;

export const outreachRejectSchema = z.object({
  reason: z.string().min(1),
});

// --- Follow-up content (AI-generated per due step) ---

export const followUpDraftResultSchema = z.object({
  subject: z.string().min(1),
  body: z.string().min(1),
  citedFactIndexes: z.array(z.number().int().min(0)),
});
export type FollowUpDraftResult = z.infer<typeof followUpDraftResultSchema>;

// --- Settings ---

export const outreachSettingsSchema = z.object({
  dailySendLimit: z.number().int().min(0).max(100000),
  followUpDayOffsets: z
    .array(z.number().int().min(1).max(365))
    .refine((arr) => arr.every((v, i) => i === 0 || v > arr[i - 1]), {
      message: "Day offsets must be strictly increasing.",
    }),
});
export type OutreachSettingsInput = z.infer<typeof outreachSettingsSchema>;
