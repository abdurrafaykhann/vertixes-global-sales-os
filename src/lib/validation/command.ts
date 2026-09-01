import { z } from "zod";

export const parseCommandRequestSchema = z.object({
  instruction: z.string().min(1).max(500),
});

// The AI Command Center can only ever trigger actions the app already
// exposes elsewhere (Research, Qualify, Delete, full auto-pipeline) — it
// never invents a new capability. "unsupported" is a first-class,
// expected outcome, not a failure: the model must say so rather than
// silently doing nothing or claiming to do something it can't.
export const COMMAND_ACTIONS = ["research", "qualify", "delete", "auto_pipeline", "unsupported"] as const;

export const commandFilterSchema = z.object({
  status: z
    .enum([
      "NEW",
      "QUALIFIED",
      "RESEARCHING",
      "OPPORTUNITY",
      "OUTREACH",
      "REPLIED",
      "QUALIFIED_CONVERSATION",
      "MEETING",
      "PROPOSAL",
      "NEGOTIATION",
      "WON",
      "LOST",
    ])
    .nullable(),
  industryContains: z.string().nullable(),
  campaignNameContains: z.string().nullable(),
  minLeadScore: z.number().int().min(0).max(100).nullable(),
  minAiOpportunityScore: z.number().int().min(0).max(100).nullable(),
  websiteOpportunityTier: z.enum(["NONE", "LOW", "MEDIUM", "HIGH"]).nullable(),
  hasWebsite: z.boolean().nullable(),
});

export const parsedCommandResultSchema = z.object({
  action: z.enum(COMMAND_ACTIONS),
  filters: commandFilterSchema,
  explanation: z.string(),
});

export type ParsedCommandResult = z.infer<typeof parsedCommandResultSchema>;
export type CommandFilter = z.infer<typeof commandFilterSchema>;

export const executeCommandRequestSchema = z.object({
  action: z.enum(["research", "qualify", "delete", "auto_pipeline"]),
  leadIds: z.array(z.string().min(1)).min(1).max(50),
});
