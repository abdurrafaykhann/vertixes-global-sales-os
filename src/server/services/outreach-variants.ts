import { getAIProvider } from "@/server/providers/get-ai-provider";
import type { StrategistContext } from "./outreach-strategist";
import { getOutreachTraining, type OutreachTrainingConfig } from "./settings";
import {
  variantGenerationResultSchema,
  type VariantGenerationResult,
  type StrategistResult,
} from "@/lib/validation/outreach-strategist";
import { OUTREACH_FRAMEWORK_GUIDE, BANNED_OPENERS_GUIDE, SUBJECT_LINE_GUIDE, CTA_GUIDE } from "@/lib/vertixes-services";

/**
 * Deterministic backstop, not just a prompt instruction — the same
 * pattern already used for the banned-phrase/placeholder gate. Found
 * in testing: a weaker model (local Ollama) reliably ignored the
 * "always sign off" and "offer the meeting link" instructions across
 * all 3 generated candidates, even though both were spelled out in the
 * prompt. This guarantees both appear on the email that's actually
 * saved/sent, regardless of how well the model followed instructions —
 * checked case-insensitively so it never double-appends if the model
 * DID include them correctly. signOff comes from the user-editable
 * Outreach Training settings (Settings → Outreach training), not a
 * hard-coded string.
 */
export function finalizeOutreachBody(body: string, calBookingUrl: string | null, signOff: string): string {
  let result = body.trim();

  const signOffNameHint = signOff.split(/\s|,|\n/).find((w) => w.length > 2) ?? signOff;
  const hasSignOff = signOffNameHint ? result.toLowerCase().includes(signOffNameHint.toLowerCase()) : false;
  if (!hasSignOff) {
    result = `${result}\n\n${signOff}`;
  }

  if (calBookingUrl && !result.includes(calBookingUrl)) {
    result = `${result}\n\nOr if it's easier, grab a time here: ${calBookingUrl}`;
  }

  return result;
}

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
  training?: OutreachTrainingConfig,
): Promise<VariantGenerationResult> {
  const ai = await getAIProvider();
  const config = training ?? (await getOutreachTraining());

  const systemPrompt = [
    "You write cold outreach emails for Vertixes Global, an AI automation agency, grounded strictly in",
    "the strategy already decided below — never invent a different reason to contact this person.",
    "Generate exactly 3 candidate emails: Angle A = OPPORTUNITY (focus on the specific improvement",
    "Vertixes could make), Angle B = PROBLEM (ask about the specific process as a genuine question, never",
    "assert it's broken), Angle C = INSIGHT (lead with the useful observation/idea itself). For each,",
    "choose whichever framework (OBSERVATION, QUESTION, AI_RETROFIT, WEBSITE_DIGITAL, HIRING_SIGNAL) the",
    "strategy's signal actually fits — never force a framework the evidence doesn't support.",
    "",
    "Framework reference — {first_name} is a literal placeholder in this reference text only; the user",
    "message below tells you the real first name to use there, or that none exists (in which case",
    "address the company/team generically instead — never invent a person's name):",
    OUTREACH_FRAMEWORK_GUIDE,
    "",
    CTA_GUIDE,
    "",
    BANNED_OPENERS_GUIDE,
    "",
    `Every email: ${config.wordCountMin}-${config.wordCountMax} words, one clear observation →`,
    "opportunity → relevance → easy CTA, cite at least one concrete fact from the numbered list by",
    "index (citedFactIndexes is metadata only — never mention it or reference indexes inside the email",
    "text). No case studies, no full service catalog, no company introduction paragraph, no multiple",
    "paragraphs of credentials. Never invent facts not in the list. Never include a bracketed placeholder",
    "like \"[Your Name]\".",
    "",
    "Beyond the primary opportunity, weave in — in plain English, one short sentence, not a bullet list —",
    "any additionalCapabilities given below as other ways Vertixes could help this same business; skip",
    "this sentence entirely if none are given, never invent one to fill the space.",
    "",
    `Tone: ${config.toneNotes}`,
    config.customInstructions ? `Additional instructions from the user: ${config.customInstructions}` : null,
    "",
    "Always close with a sign-off on its own lines, exactly:",
    `"${config.signOff}"`,
    "",
    "Never propose or imply a specific date/time for a call/demo/meeting — no real availability has been",
    "confirmed. If a real meeting-booking link is given below, you may offer it as a SECONDARY, optional",
    "way to connect (e.g. \"Or if it's easier, grab a time here: <link>\") placed after the sign-off —",
    "never as the primary CTA, never altered, never invented if none is given.",
    "",
    "Score each variant 0-100 on: evidence strength, relevance, specificity, naturalness, brevity,",
    "clarity, CTA friction (lower friction scores higher), and opportunity strength — explain the score",
    "in one sentence. Set selectedIndex to the single strongest variant. Also produce subjectCandidates:",
    "3-5 alternate subject lines for the SELECTED variant specifically (not one per variant).",
    "",
    SUBJECT_LINE_GUIDE,
    "",
    "Respond with JSON matching the given schema only.",
  ]
    .filter((line) => line !== null)
    .join("\n");

  const userMessage = [
    `Company: ${company.name}`,
    ctx.contact?.name
      ? `Contact's real first name to address them by: ${ctx.contact.name.split(" ")[0]}`
      : "No real named contact is on file — address the company/team generically (e.g. \"Hi {company} team\"); never invent a person's name.",
    `Signal: ${strategy.signal}`,
    `Evidence: ${strategy.evidenceStatement}${strategy.evidenceSourceUrl ? ` (source: ${strategy.evidenceSourceUrl})` : ""}`,
    `Opportunity: ${strategy.opportunitySummary}`,
    `Vertixes solution (primary): ${strategy.vertixesSolution}`,
    strategy.additionalCapabilities.length > 0
      ? `Additional relevant capabilities (weave in briefly, plain English): ${strategy.additionalCapabilities.join(" | ")}`
      : "No additional capabilities identified — do not add that sentence.",
    `Outreach angle direction: ${strategy.outreachAngle}`,
    `Suggested CTA direction: ${strategy.cta}`,
    ctx.websiteConceptPreviewUrl
      ? `A real website concept/preview has already been generated for this company at ${ctx.websiteConceptPreviewUrl} — if it fits naturally, you may reference that a concept/preview is ready and include this exact URL verbatim; never alter it or invent a different one.`
      : null,
    ctx.calBookingUrl
      ? `Real meeting-booking link (secondary/optional CTA only, verbatim, never altered): ${ctx.calBookingUrl}`
      : "No real meeting-booking link is configured — do not include one.",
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
