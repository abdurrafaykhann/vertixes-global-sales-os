import { db } from "@/server/db";
import { getAIProvider } from "@/server/providers/get-ai-provider";
import { qcResultSchema, type QcResult, type StrategistResult } from "@/lib/validation/outreach-strategist";

/**
 * AI-reviewed quality gate — runs IN ADDITION to (never instead of)
 * the deterministic banned-phrase/placeholder check in
 * outreach-quality.ts, which still runs first as a cheap first line of
 * defense. This is the itemized review from
 * docs/workflows.md §Outreach Quality Control: every dimension must
 * independently be OK for the draft to reach Pending Approval. A
 * REJECT blocks the draft from ever being saved, same as the
 * deterministic gate already does.
 */
export async function checkOutreachQualityAI(
  companyId: string,
  strategy: StrategistResult,
  subject: string,
  body: string,
  citedFacts: string[],
): Promise<QcResult> {
  const recentSent = await db.outreach.findMany({
    where: { companyId: { not: companyId }, status: "SENT" },
    orderBy: { sentAt: "desc" },
    take: 5,
    select: { subject: true, body: true },
  });

  const ai = await getAIProvider();

  const systemPrompt = [
    "You are Outreach Quality Control for Vertixes Global — the last check before a human ever sees this",
    "cold email draft. Review it against every dimension below independently; passed must be true only",
    "if every dimension is ok.",
    "",
    "evidence: does every factual claim in the email have real supporting evidence given below?",
    "relevance: is the email genuinely relevant to this specific recipient, not generic?",
    "personalization: is personalization based on meaningful business information (not just name/company/",
    "city inserted into a template)?",
    "opportunity: is there a legitimate opportunity being pointed at, not a fabricated one?",
    "vertixesFit: does the proposed solution actually match what Vertixes offers (see the strategist's",
    "chosen solution below), not something invented?",
    "naturalness: does this sound like a human founder wrote it, not an AI template?",
    "brevity: is it unnecessarily long (over ~100 words, multiple paragraphs, a service catalog)?",
    "cta: is the call to action low-friction (not \"schedule a 30-minute call\")?",
    "hype: does it contain unnecessary AI buzzwords or hype language?",
    "fabrication: did the email invent any fact, number, testimonial, or commitment not in the evidence?",
    "spamRisk: does it read like mass marketing rather than a specific note to one person?",
    "repetition: does it read as near-identical to a recently sent email (given below), rather than a",
    "fresh, specific message?",
    "",
    "Every dimension needs a one-sentence note explaining ok or not-ok. reasons should list the specific,",
    "actionable problems for any dimension marked not ok — empty array if all pass. Respond with JSON",
    "matching the given schema only.",
  ].join("\n");

  const userMessage = [
    `Strategist's identified signal: ${strategy.signal}`,
    `Strategist's evidence: ${strategy.evidenceStatement}`,
    `Strategist's identified opportunity: ${strategy.opportunitySummary}`,
    `Strategist's chosen Vertixes solution: ${strategy.vertixesSolution}`,
    "",
    `Facts actually cited in this draft: ${citedFacts.length > 0 ? citedFacts.join(" | ") : "(none)"}`,
    "",
    `Subject: ${subject}`,
    `Body:\n${body}`,
    "",
    recentSent.length > 0
      ? `Recently sent emails to other companies (check for repetition):\n${recentSent.map((o) => `- ${o.subject}: ${o.body.slice(0, 150)}`).join("\n")}`
      : "No other recently sent emails to compare against.",
  ].join("\n");

  const res = await ai.complete({
    task: "outreach.qc",
    systemPrompt,
    messages: [{ role: "user", content: userMessage }],
    responseSchema: qcResultSchema,
  });
  return res.parsed!;
}
