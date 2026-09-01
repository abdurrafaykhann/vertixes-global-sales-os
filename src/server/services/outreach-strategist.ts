import { db } from "@/server/db";
import { getAIProvider } from "@/server/providers/get-ai-provider";
import { getLatestResearchBundle } from "./research-retrieval";
import { getLatestReadyConcept, previewUrlFor } from "./website-concept";
import { getCalBookingUrl } from "./cal-integration";
import { strategistResultSchema, type StrategistResult } from "@/lib/validation/outreach-strategist";
import { VERTIXES_POSITIONING } from "@/lib/vertixes-services";

export interface StrategistContext {
  bundle: NonNullable<Awaited<ReturnType<typeof getLatestResearchBundle>>>;
  contact: { id: string; name: string; jobTitle: string | null; email: string | null; seniority: string } | undefined;
  websiteConceptPreviewUrl: string | null;
  websiteConceptPitch: string | null;
  previousInteractions: string;
  // The user's real Cal.com link, when configured — never fabricated,
  // never a placeholder. Offered as a secondary, optional way to
  // connect; the primary CTA stays low-friction, not "book a call".
  calBookingUrl: string | null;
}

/**
 * Gathers everything that already exists in the OS for this
 * opportunity — research, evidence, the internal sales angle already
 * computed by ensureSalesIntelligence(), contact seniority, and real
 * prior send/reply history — so the strategist (and the email
 * generator after it) never has to invent a reason to reach out. See
 * docs/workflows.md §Outreach Strategist: LEAD → RESEARCH → SIGNAL →
 * OPPORTUNITY → VERTIXES SOLUTION → OUTREACH STRATEGY → EMAIL → QC →
 * APPROVAL → SEND.
 */
export async function buildStrategistContext(
  opportunity: { id: string; companyId: string; company: { contacts: { id: string; name: string; jobTitle: string | null; email: string | null; seniority: string }[] } },
): Promise<StrategistContext> {
  const bundle = await getLatestResearchBundle(opportunity.companyId);
  if (!bundle) throw new Error("No research found for this company — run Research first.");

  const contact = opportunity.company.contacts.find((c) => c.email) ?? opportunity.company.contacts[0];
  const concept = await getLatestReadyConcept(opportunity.companyId);

  const priorOutreach = await db.outreach.findMany({
    where: { companyId: opportunity.companyId, status: "SENT" },
    orderBy: { sentAt: "desc" },
    take: 3,
    select: { subject: true, sentAt: true, angle: true },
  });
  const priorReplies = await db.message.findMany({
    where: { conversation: { companyId: opportunity.companyId }, direction: "INBOUND" },
    orderBy: { createdAt: "desc" },
    take: 3,
    select: { intent: true, receivedAt: true, body: true },
  });

  const previousInteractions =
    priorOutreach.length === 0 && priorReplies.length === 0
      ? "None — this is the first outreach to this company."
      : [
          ...priorOutreach.map(
            (o) => `Sent ${o.sentAt?.toISOString().slice(0, 10)}: "${o.subject}"${o.angle ? ` (angle: ${o.angle})` : ""}, no reply yet unless noted below.`,
          ),
          ...priorReplies.map(
            (m) => `Reply received ${m.receivedAt?.toISOString().slice(0, 10) ?? ""} — intent ${m.intent ?? "UNKNOWN"}: "${m.body.slice(0, 200)}"`,
          ),
        ].join("\n");

  return {
    bundle,
    contact,
    websiteConceptPreviewUrl: concept ? previewUrlFor(concept.previewToken) : null,
    websiteConceptPitch: concept?.redesignPitch ?? null,
    previousInteractions,
    calBookingUrl: getCalBookingUrl(),
  };
}

export async function runOutreachStrategist(
  company: { name: string; industry: string | null; location: string | null; sizeRange: string | null },
  ctx: StrategistContext,
): Promise<StrategistResult> {
  const { bundle, contact } = ctx;

  const problemList =
    bundle.problems.length > 0
      ? bundle.problems
          .map((p, i) => `[${i}] ${p.statement}${p.whyItMatters ? ` — ${p.whyItMatters}` : ""} (${p.confidenceTier})`)
          .join("\n")
      : "(no confirmed problems on file)";

  const evidenceList =
    bundle.evidence.length > 0
      ? bundle.evidence.map((e, i) => `[${i}] ${e.statement}${e.sourceUrl ? ` (source: ${e.sourceUrl})` : ""}`).join("\n")
      : "(no evidence on file)";

  const ai = await getAIProvider();

  const systemPrompt = [
    "You are the Outreach Strategist for Vertixes Global, an AI automation agency. Before any email is",
    "written, you decide WHY a specific person at a specific company should be contacted — grounded",
    "ONLY in the real research, evidence, and sales intelligence given below. Never invent a signal,",
    "a fact, or a piece of evidence that isn't actually present in the input. Think in this order:",
    "(1) what legitimate business opportunity does the evidence actually support — never start from",
    "\"what can we sell them\"; (2) can Vertixes genuinely help, using the positioning reference given;",
    "(3) if yes, what is the single clearest primary capability (vertixesSolution) — the one the whole",
    "outreach is built around; (4) beyond that, are there 1-3 OTHER concrete, plain-English ways Vertixes",
    "could realistically help this same business (additionalCapabilities) — each grounded in the same",
    "evidence/business context, described the way you'd explain it to a non-technical business owner,",
    "never jargon, never a generic capability pulled from the positioning list without a real reason it",
    "applies here; leave additionalCapabilities empty rather than padding it with a weak or generic entry;",
    "(5) what is the most natural reason this specific person would reply. signal is the one concrete,",
    "specific observation this outreach is built around (not a generic industry fact). evidenceStatement",
    "must be copied or closely paraphrased from the numbered evidence/problems given, with",
    "evidenceSourceUrl set from that item's real source if it has one, else null — never fabricate a URL.",
    "decisionMakerRelevance should weigh the contact's real seniority given below, not be guessed",
    "independently. confidence is an honest 0-100: high only when the signal is a CONFIRMED_OBSERVATION",
    "with a real source, low when it rests on a WEAK_INFERENCE or thin evidence.",
    "",
    "Vertixes Global's positioning (reference only — every capability you name, primary or additional,",
    "must have a real reason it applies to this specific business, never a generic list dump):",
    VERTIXES_POSITIONING,
    "",
    "Respond with JSON matching the given schema only.",
  ].join(" \n");

  const userMessage = [
    `Company: ${company.name}`,
    company.industry ? `Industry: ${company.industry}` : null,
    company.location ? `Location: ${company.location}` : null,
    company.sizeRange ? `Company size: ${company.sizeRange}` : null,
    contact ? `Contact: ${contact.name}${contact.jobTitle ? `, ${contact.jobTitle}` : ""} (seniority: ${contact.seniority})` : "Contact: none on file",
    bundle.salesIntelligence?.salesAngle ? `Internal sales angle already identified: ${bundle.salesIntelligence.salesAngle}` : null,
    bundle.salesIntelligence?.recommendedCta ? `Internal recommended CTA: ${bundle.salesIntelligence.recommendedCta}` : null,
    ctx.websiteConceptPreviewUrl ? `A website concept/preview has already been generated for this company: ${ctx.websiteConceptPitch}` : null,
    "",
    "Previous interactions with this company:",
    ctx.previousInteractions,
    "",
    "Numbered problems (real, confidence-tiered):",
    problemList,
    "",
    "Numbered evidence:",
    evidenceList,
  ]
    .filter(Boolean)
    .join("\n");

  const res = await ai.complete({
    task: "outreach.strategize",
    systemPrompt,
    messages: [{ role: "user", content: userMessage }],
    responseSchema: strategistResultSchema,
  });
  return res.parsed!;
}
