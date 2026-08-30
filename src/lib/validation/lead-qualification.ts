import { z } from "zod";

export const leadQualifyRequestSchema = z.object({
  leadId: z.string().min(1),
});

// Fast, pre-research AI qualification — deliberately separate from the
// Opportunity Engine's deterministic post-research score. This runs on
// whatever basic company info is on file at ingestion time, before
// Research has ever been triggered, so a lead can be triaged before
// deciding whether it's worth the deeper research pass.
//
// contactSeniority is UNKNOWN whenever there's no real named contact to
// judge from (e.g. a "General Contact" placeholder with no job title) —
// the model is instructed to never guess a person's seniority from
// nothing, only classify when a real name/title is actually on file.
export const CONTACT_SENIORITIES = ["DECISION_MAKER", "TEAM_MEMBER", "UNKNOWN"] as const;

export const leadQualificationResultSchema = z.object({
  score: z.number().int().min(0).max(100),
  reasoning: z.string(),
  contactSeniority: z.enum(CONTACT_SENIORITIES),
  contactSeniorityReasoning: z.string(),
});
export type LeadQualificationResult = z.infer<typeof leadQualificationResultSchema>;
