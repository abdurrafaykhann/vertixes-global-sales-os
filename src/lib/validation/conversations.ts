import { z } from "zod";

export const REPLY_INTENTS = [
  "INTERESTED",
  "NOT_INTERESTED",
  "QUESTION",
  "PRICE",
  "REQUEST_DEMO",
  "REQUEST_CASE_STUDY",
  "REQUEST_MEETING",
  "LATER",
  "REFERRAL",
  "OUT_OF_OFFICE",
  "UNSUBSCRIBE",
  "UNKNOWN",
] as const;

export const replyClassificationResultSchema = z.object({
  intent: z.enum(REPLY_INTENTS),
  sentiment: z.enum(["POSITIVE", "NEUTRAL", "NEGATIVE"]),
  confidence: z.number().int().min(0).max(100),
  reasoning: z.string(),
});
export type ReplyClassificationResult = z.infer<typeof replyClassificationResultSchema>;

export const conversationResponseResultSchema = z.object({
  recommendedResponse: z.string(),
});
export type ConversationResponseResult = z.infer<typeof conversationResponseResultSchema>;

export const conversationSettingsSchema = z.object({
  escalationConfidenceThreshold: z.number().int().min(0).max(100),
  legalKeywords: z.array(z.string().min(1)),
});
export type ConversationSettingsInput = z.infer<typeof conversationSettingsSchema>;
