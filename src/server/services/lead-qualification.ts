import { db } from "@/server/db";
import { getAIProvider } from "@/server/providers/get-ai-provider";
import { leadQualificationResultSchema } from "@/lib/validation/lead-qualification";
import { logActivity } from "./activity";
import { inferredDescriptor, recordFact } from "./provenance";
import { scoreLead } from "./scoring/score-lead";

function pickContact<T extends { email: string | null }>(contacts: T[]): T | undefined {
  return contacts.find((c) => c.email) ?? contacts[0];
}

/**
 * Fast, pre-research AI qualification score for a single lead — runs
 * on whatever basic company/contact info is on file, without needing
 * Research to have been run first. Deliberately separate from the
 * Opportunity Engine's deterministic post-research score, which needs
 * Problem/Evidence/SolutionMatch data that doesn't exist yet at this
 * stage. Also assesses whether the primary contact looks like a real
 * decision-maker vs. a generic team member — honestly UNKNOWN when
 * there's no real name/title to judge from, never guessed.
 */
export async function qualifyLead(leadId: string) {
  const lead = await db.lead.findUnique({
    where: { id: leadId },
    include: { company: { include: { contacts: true } } },
  });
  if (!lead) throw new Error("Lead not found");

  const contact = pickContact(lead.company.contacts);
  const hasRealContactSignal = Boolean(contact && (contact.jobTitle || (contact.name && contact.name !== "General Contact")));

  const ai = await getAIProvider();

  const systemPrompt = [
    "You are a lead-qualification analyst for Vertixes Global, an AI automation agency. Given only the",
    "basic company/contact info below (no deep research has been done yet), do two things.",
    "",
    "1) score (0-100): how promising this lead is to pursue. Consider: does it look like a real,",
    "operating business; industry fit for AI automation services (most businesses can benefit, but",
    "service/operations-heavy businesses are stronger fits); contactability (real website, email, phone",
    "on file); apparent company size as a rough budget-potential proxy. Never fabricate — base the score",
    "only on what's given; if information is sparse, score conservatively and say so in reasoning.",
    "",
    "2) contactSeniority: classify the contact as DECISION_MAKER, TEAM_MEMBER, or UNKNOWN — based ONLY",
    "on their actual name and job title if given. If the contact has no real name (e.g. a generic",
    "\"General Contact\" placeholder) or no job title, you MUST answer UNKNOWN — never guess someone's",
    "seniority from the company's industry, size, or email address alone.",
    "",
    "Respond with JSON matching the given schema only.",
  ].join(" ");

  const userMessage = [
    `Company: ${lead.company.name}`,
    lead.company.industry ? `Industry: ${lead.company.industry}` : null,
    lead.company.location ? `Location: ${lead.company.location}` : null,
    lead.company.website ? `Website: ${lead.company.website}` : "Website: none on file",
    lead.company.sizeRange ? `Company size: ${lead.company.sizeRange}` : null,
    lead.company.description ? `Description: ${lead.company.description}` : null,
    "",
    contact
      ? `Primary contact: name="${contact.name}", jobTitle="${contact.jobTitle ?? "(none on file)"}", has email: ${Boolean(contact.email)}, has phone: ${Boolean(contact.phone)}`
      : "Primary contact: none on file",
  ]
    .filter(Boolean)
    .join("\n");

  const res = await ai.complete({
    task: "lead.qualify",
    systemPrompt,
    messages: [{ role: "user", content: userMessage }],
    responseSchema: leadQualificationResultSchema,
  });
  const result = res.parsed!;

  // Belt-and-suspenders: never let a model override our own honest
  // "no signal" determination even if it ignored the instruction.
  const contactSeniority = hasRealContactSignal ? result.contactSeniority : "UNKNOWN";

  if (contact) {
    await db.contact.update({
      where: { id: contact.id },
      data: { seniority: contactSeniority, seniorityReasoning: result.contactSeniorityReasoning },
    });
    // AI-assessed from name/job title only — recorded as an unverified inference, never a fact (audit F-07).
    await recordFact({
      entityType: "Contact",
      entityId: contact.id,
      field: "seniority",
      value: contactSeniority,
      ...inferredDescriptor(result.contactSeniorityReasoning ?? null),
    });
  }

  // The stored score is the transparent one: the AI's number is a single capped component of it, and
  // its reasoning is kept. Scoring runs after the seniority update so that signal is included.
  const breakdown = await scoreLead(leadId, { ai: { score: result.score, reasoning: result.reasoning } });

  await logActivity({
    companyId: lead.companyId,
    leadId: lead.id,
    type: "LEAD_QUALIFIED",
    message: `Scored ${lead.company.name} ${breakdown.score}/100 (${breakdown.confidence} confidence; AI assessment ${result.score}/100). Contact: ${contactSeniority.replace("_", " ").toLowerCase()}.`,
  });

  return { leadId, score: breakdown.score, reasoning: result.reasoning, contactSeniority };
}
