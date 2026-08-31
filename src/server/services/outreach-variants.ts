import { getAIProvider } from "@/server/providers/get-ai-provider";
import type { StrategistContext } from "./outreach-strategist";
import {
  variantGenerationResultSchema,
  type VariantGenerationResult,
  type StrategistResult,
} from "@/lib/validation/outreach-strategist";
import { OUTREACH_FRAMEWORK_GUIDE, BANNED_OPENERS_GUIDE, SUBJECT_LINE_GUIDE, CTA_GUIDE } from "@/lib/vertixes-services";

export function buildOutreachFactsList(bundle: StrategistContext["bundle"]) {
  const facts: string[] = [];
  for (const p of bundle.problems) {
    facts.push(`Problem: ${p.statement}${p.whyItMatters ? ` — ${p.whyItMatters}` : ""}`);
  }
  for (const e of bundle.evidence) {
    facts.push(`Evidence: ${e.statement}`);
  }
  return { facts, text: facts.map((f, i) => `[${i}] ${f}`).join("\n") };
}

/**
 * Generates up to 3 internally-scored candidate emails — Angle A
 * (Opportunity), Angle B (Problem, framed as a genuine question rather
 * than an assumption), Angle C (Insight) — each free to pick whichever
 * of the 5 frameworks fits the strategy naturally, then picks the
 * strongest. The prospect only ever sees the selected one; the other
 * two are kept for analytics/review, never shown to the prospect. See
 * docs/workflows.md §Outreach angles.
 */
export async function generateOutreachVariants(
  company: { name: string },
  strategy: StrategistResult,
  ctx: StrategistContext,
  factsText: string,
): Promise<VariantGenerationResult> {
  const ai = await getAIProvider();

  const systemPrompt = [
    "You write cold outreach emails for Vertixes Global, an AI automation agency, grounded strictly in",
    "the strategy already decided below — never invent a different reason to contact this person.",
    "Generate exactly 3 candidate emails: Angle A = OPPORTUNITY (focus on the specific improvement",
    "Vertixes could make), Angle B = PROBLEM (ask about the specific process as a genuine question, never",
    "assert it's broken), Angle C = INSIGHT (lead with the useful observation/idea itself). For each,",
    "choose whichever framework (OBSERVATION, QUESTION, AI_RETROFIT, WEBSITE_DIGITAL, HIRING_SIGNAL) the",
    "strategy's signal actually fits — never force a framework the evidence doesn't support.",
    "",
    "Framework reference:",
    OUTREACH_FRAMEWORK_GUIDE,
    "",
    CTA_GUIDE,
    "",
    BANNED_OPENERS_GUIDE,
    "",
    "Every email: 50-100 words (shorter is better), one clear observation → opportunity → relevance →",
    "easy CTA, cite at least one concrete fact from the numbered list by index (citedFactIndexes is",
    "metadata only — never mention it or reference indexes inside the email text). No case studies, no",
    "service catalog, no company introduction paragraph, no multiple paragraphs of credentials. Never",
    "invent facts not in the list. Never include a bracketed placeholder like \"[Your Name]\"; sign as",
    "\"Rafay, Founder, Vertixes Global\" only if a sign-off is natural for the framework used. Never",
    "propose or imply a specific date/time for a call/demo/meeting — no real availability has been",
    "confirmed.",
    "",
    "Score each variant 0-100 on: evidence strength, relevance, specificity, naturalness, brevity,",
    "clarity, CTA friction (lower friction scores higher), and opportunity strength — explain the score",
    "in one sentence. Set selectedIndex to the single strongest variant. Also produce subjectCandidates:",
    "3-5 alternate subject lines for the SELECTED variant specifically (not one per variant).",
    "",
    SUBJECT_LINE_GUIDE,
    "",
    "Respond with JSON matching the given schema only.",
  ].join("\n");

  const userMessage = [
    `Company: ${company.name}`,
    `Signal: ${strategy.signal}`,
    `Evidence: ${strategy.evidenceStatement}${strategy.evidenceSourceUrl ? ` (source: ${strategy.evidenceSourceUrl})` : ""}`,
    `Opportunity: ${strategy.opportunitySummary}`,
    `Vertixes solution: ${strategy.vertixesSolution}`,
    `Outreach angle direction: ${strategy.outreachAngle}`,
    `Suggested CTA direction: ${strategy.cta}`,
    ctx.websiteConceptPreviewUrl
      ? `A real website concept/preview has already been generated for this company at ${ctx.websiteConceptPreviewUrl} — if it fits naturally, you may reference that a concept/preview is ready and include this exact URL verbatim; never alter it or invent a different one.`
      : null,
    "",
    "Numbered facts (cite by index):",
    factsText || "(no facts available)",
  ]
    .filter(Boolean)
    .join("\n");

  const res = await ai.complete({
    task: "outreach.variants",
    systemPrompt,
    messages: [{ role: "user", content: userMessage }],
    responseSchema: variantGenerationResultSchema,
  });
  return res.parsed!;
}
