import { db } from "@/server/db";
import { getAIProvider } from "@/server/providers/get-ai-provider";
import { getEmailProvider } from "@/server/providers/get-email-provider";
import { EmailProviderNotConfiguredError } from "@/server/providers/email-provider";
import { getLatestResearchBundle } from "./research-retrieval";
import { getLatestReadyConcept, previewUrlFor } from "./website-concept";
import { checkOutreachQuality, type QualityCheckResult } from "./outreach-quality";
import { logActivity } from "./activity";
import {
  getDailySendUsage,
  recordDailySendUsage,
  getFollowUpDayOffsets,
} from "./settings";
import { outreachDraftResultSchema, followUpDraftResultSchema } from "@/lib/validation/outreach";
import { hasUnsubscribed } from "./conversations";

export class OutreachQualityError extends Error {
  constructor(public readonly quality: QualityCheckResult) {
    super(
      quality.bannedPhraseHits.length > 0
        ? `Draft failed the quality filter — generic phrase(s) found: ${quality.bannedPhraseHits.join(", ")}.`
        : quality.hasPlaceholder
          ? "Draft failed the quality filter — it contains an unfilled placeholder like \"[Your Name]\"."
          : "Draft failed the quality filter — it doesn't cite any concrete fact from the research.",
    );
    this.name = "OutreachQualityError";
  }
}

// Lead statuses at or beyond a genuine reply/advance — a follow-up
// scheduled before this happened is no longer relevant. Real inbound
// reply detection arrives with Phase 7 (Conversation Intelligence);
// until then, a lead status that has moved this far forward is the
// honest signal available that something already happened.
const STOP_FOLLOWUP_STATUSES = new Set([
  "REPLIED",
  "QUALIFIED_CONVERSATION",
  "MEETING",
  "PROPOSAL",
  "NEGOTIATION",
  "WON",
  "LOST",
]);

function buildFactsList(bundle: NonNullable<Awaited<ReturnType<typeof getLatestResearchBundle>>>) {
  const facts: string[] = [];
  for (const p of bundle.problems) {
    facts.push(`Problem: ${p.statement}${p.whyItMatters ? ` — ${p.whyItMatters}` : ""}`);
  }
  for (const e of bundle.evidence) {
    facts.push(`Evidence: ${e.statement}`);
  }
  return { facts, text: facts.map((f, i) => `[${i}] ${f}`).join("\n") };
}

function pickContact(contacts: { id: string; email: string | null }[]) {
  return contacts.find((c) => c.email) ?? contacts[0];
}

/**
 * Generates (or regenerates) the single Outreach draft for an
 * Opportunity — one row per Opportunity forever (unique constraint),
 * which is the duplicate-outreach-prevention mechanism: an Opportunity
 * already sent can never get a second draft. Throws OutreachQualityError
 * if the draft fails the banned-phrase/fact-citation gate rather than
 * ever saving a non-compliant draft as Pending Approval.
 */
export async function generateOutreachDraft(opportunityId: string) {
  const opportunity = await db.opportunity.findUnique({
    where: { id: opportunityId },
    include: { company: { include: { contacts: true } } },
  });
  if (!opportunity) throw new Error("Opportunity not found");
  if (!opportunity.leadId) throw new Error("Opportunity has no associated lead");

  const existing = await db.outreach.findUnique({ where: { opportunityId } });
  if (existing?.status === "SENT") {
    throw new Error("Outreach for this opportunity has already been sent — it cannot be re-drafted.");
  }

  const bundle = await getLatestResearchBundle(opportunity.companyId);
  if (!bundle) throw new Error("No research found for this company — run Research first.");

  const { facts, text: factsText } = buildFactsList(bundle);
  const ai = await getAIProvider();

  const websiteConcept = await getLatestReadyConcept(opportunity.companyId);

  const systemPrompt = [
    "You write cold outreach emails for Vertixes Global, an AI automation agency, to prospective",
    "clients. Every email must be short (under 150 words), specific, and reference at least one",
    "concrete fact from the numbered list given below — weave it naturally into the prose. Separately,",
    "list which fact indexes you used in the citedFactIndexes JSON field — that field is metadata only,",
    "never mention it, its name, or its indexes inside the email text itself. Never use: \"Dear",
    "Sir/Madam\", \"Hope you're doing well\", \"I came across your amazing company\", or similar generic",
    "AI-sales-sounding openers. Never invent facts, figures, or claims not supported by the research",
    "given. The body must be complete, ready-to-send prose — never include a bracketed placeholder like",
    "\"[Your Name]\" or \"[Company]\"; if you sign off, sign as \"The Vertixes Global team\". End with a",
    "soft, specific call to action — not a generic \"let's hop on a call\". Never propose or imply a",
    "specific date or time for a call/demo/meeting (e.g. \"next Tuesday at 10am\") — no real availability",
    "has been confirmed, so that would be a fabricated commitment; instead invite them to suggest a time",
    "or ask a specific next-step question.",
    websiteConcept
      ? "A real website concept has already been generated for this company (given below) — if it fits" +
        " naturally, you may reference that a concept/preview is ready and include its exact preview URL" +
        " verbatim; never alter the URL or invent a different one."
      : null,
    "Respond with JSON matching the given schema only.",
  ]
    .filter(Boolean)
    .join(" ");

  const userMessage = [
    `Company: ${opportunity.company.name}`,
    bundle.salesIntelligence?.salesAngle ? `Sales angle: ${bundle.salesIntelligence.salesAngle}` : null,
    bundle.salesIntelligence?.recommendedCta ? `Recommended CTA: ${bundle.salesIntelligence.recommendedCta}` : null,
    websiteConcept
      ? `Website concept preview URL: ${previewUrlFor(websiteConcept.previewToken)}\nWebsite concept pitch: ${websiteConcept.redesignPitch}`
      : null,
    "",
    "Numbered facts (cite by index):",
    factsText || "(no facts available)",
  ]
    .filter(Boolean)
    .join("\n");

  const res = await ai.complete({
    task: "outreach.generate",
    systemPrompt,
    messages: [{ role: "user", content: userMessage }],
    responseSchema: outreachDraftResultSchema,
  });
  const draft = res.parsed!;

  const citedFacts = draft.citedFactIndexes.filter((i) => i >= 0 && i < facts.length).map((i) => facts[i]);

  const quality = checkOutreachQuality(`${draft.subject}\n${draft.body}`, citedFacts.length);
  if (!quality.passed) throw new OutreachQualityError(quality);

  const contact = pickContact(opportunity.company.contacts);

  const data = {
    leadId: opportunity.leadId,
    companyId: opportunity.companyId,
    contactId: contact?.id,
    status: "PENDING_APPROVAL" as const,
    subject: draft.subject,
    body: draft.body,
    citedFacts,
    rejectionReason: null,
  };

  const outreach = await db.outreach.upsert({
    where: { opportunityId },
    create: { opportunityId, ...data },
    update: data,
  });

  await logActivity({
    companyId: opportunity.companyId,
    leadId: opportunity.leadId,
    type: "OUTREACH_DRAFTED",
    message: `Outreach draft ${existing ? "regenerated" : "generated"} for ${opportunity.company.name}.`,
  });

  return outreach;
}

export async function updateOutreachDraft(id: string, input: { subject?: string; body?: string }) {
  const outreach = await db.outreach.findUnique({ where: { id } });
  if (!outreach) throw new Error("Outreach not found");
  if (outreach.status === "SENT") throw new Error("This outreach has already been sent and cannot be edited.");

  const subject = input.subject ?? outreach.subject;
  const body = input.body ?? outreach.body;

  const quality = checkOutreachQuality(`${subject}\n${body}`, outreach.citedFacts.length);
  if (!quality.passed) throw new OutreachQualityError(quality);

  return db.outreach.update({
    where: { id },
    data: { subject, body, status: "PENDING_APPROVAL" },
  });
}

export async function rejectOutreachDraft(id: string, reason: string) {
  const outreach = await db.outreach.update({
    where: { id },
    data: { status: "REJECTED", rejectionReason: reason },
    include: { company: true },
  });

  await logActivity({
    companyId: outreach.companyId,
    leadId: outreach.leadId,
    type: "OUTREACH_REJECTED",
    message: `Outreach rejected for ${outreach.company.name}: ${reason}`,
  });

  return outreach;
}

async function scheduleFollowUps(outreachId: string, sentAt: Date) {
  const offsets = await getFollowUpDayOffsets();
  if (offsets.length === 0) return;

  await db.followUp.createMany({
    data: offsets.map((dayOffset, i) => ({
      outreachId,
      sequenceStep: i + 1,
      dayOffset,
      scheduledFor: new Date(sentAt.getTime() + dayOffset * 24 * 60 * 60 * 1000),
      status: "SCHEDULED" as const,
    })),
  });
}

/**
 * "Approve & Send" is one combined action per docs/workflows.md's
 * pipeline diagram — approval without a working, configured
 * EmailProvider is recorded (status: APPROVED) but the send is clearly
 * blocked rather than faked, per the Phase 6 exit check.
 */
export async function approveAndSendOutreach(id: string, userId: string) {
  const outreach = await db.outreach.findUnique({
    where: { id },
    include: { contact: true, company: true, lead: true },
  });
  if (!outreach) throw new Error("Outreach not found");
  if (outreach.status === "SENT") throw new Error("This outreach has already been sent.");
  if (outreach.status !== "PENDING_APPROVAL") {
    throw new Error(`Cannot approve outreach in status ${outreach.status} — regenerate or edit it first.`);
  }

  const quality = checkOutreachQuality(`${outreach.subject}\n${outreach.body}`, outreach.citedFacts.length);
  if (!quality.passed) throw new OutreachQualityError(quality);

  await db.outreach.update({
    where: { id },
    data: { status: "APPROVED", approvedById: userId, approvedAt: new Date() },
  });
  await logActivity({
    companyId: outreach.companyId,
    leadId: outreach.leadId,
    type: "OUTREACH_APPROVED",
    message: `Outreach approved for ${outreach.company.name}.`,
  });

  if (!outreach.contact?.email) {
    throw new Error("Approved, but there is no contact email on file — add one before it can be sent.");
  }

  if (await hasUnsubscribed(outreach.companyId)) {
    throw new Error("This company has an unsubscribe on file — sending is blocked and enforced at the send layer.");
  }

  const { remaining } = await getDailySendUsage();
  if (remaining <= 0) {
    throw new Error("Approved, but today's daily send limit has been reached — it will send once the limit resets.");
  }

  const emailProvider = getEmailProvider();
  if (!emailProvider.isConfigured()) {
    throw new EmailProviderNotConfiguredError();
  }

  try {
    await emailProvider.send({ to: outreach.contact.email, subject: outreach.subject, body: outreach.body });
  } catch (err) {
    await db.outreach.update({
      where: { id },
      data: { status: "FAILED", failedReason: err instanceof Error ? err.message : "Send failed." },
    });
    await logActivity({
      companyId: outreach.companyId,
      leadId: outreach.leadId,
      type: "OUTREACH_FAILED",
      message: `Outreach send failed for ${outreach.company.name}.`,
    });
    throw err;
  }

  const sentAt = new Date();
  const updated = await db.outreach.update({
    where: { id },
    data: { status: "SENT", sentAt },
  });
  await recordDailySendUsage(1);
  await logActivity({
    companyId: outreach.companyId,
    leadId: outreach.leadId,
    type: "OUTREACH_SENT",
    message: `Outreach sent to ${outreach.contact.email} for ${outreach.company.name}.`,
  });

  if (!STOP_FOLLOWUP_STATUSES.has(outreach.lead.status) && outreach.lead.status !== "OUTREACH") {
    await db.lead.update({ where: { id: outreach.leadId }, data: { status: "OUTREACH" } });
  }

  await scheduleFollowUps(updated.id, sentAt);

  return updated;
}

export function listOutreach() {
  return db.outreach.findMany({
    orderBy: { createdAt: "desc" },
    include: { company: true, contact: true, opportunity: true, followUps: true },
  });
}

export function listFollowUps() {
  return db.followUp.findMany({
    orderBy: { scheduledFor: "asc" },
    include: { outreach: { include: { company: true, contact: true } } },
  });
}

export async function stopFollowUp(id: string, reason: string) {
  const followUp = await db.followUp.update({
    where: { id },
    data: { status: "STOPPED", stoppedReason: reason },
    include: { outreach: { include: { company: true } } },
  });

  await logActivity({
    companyId: followUp.outreach.companyId,
    leadId: followUp.outreach.leadId,
    type: "FOLLOWUP_STOPPED",
    message: `Follow-up step ${followUp.sequenceStep} stopped for ${followUp.outreach.company.name}: ${reason}`,
  });

  return followUp;
}

async function generateFollowUpDraft(
  outreach: { subject: string; body: string; companyId: string; company: { name: string } },
  sequenceStep: number,
  dayOffset: number,
) {
  const bundle = await getLatestResearchBundle(outreach.companyId);
  if (!bundle) throw new Error("No research found for this company.");

  const { facts, text: factsText } = buildFactsList(bundle);
  const ai = await getAIProvider();

  const stepTone =
    dayOffset <= 3
      ? "a brief, low-pressure reminder"
      : dayOffset <= 7
        ? "a value-add follow-up that shares one new, concrete point of value"
        : "a final, respectful follow-up that offers to close the loop";

  const systemPrompt = [
    `You write a follow-up email (step ${sequenceStep}, day ${dayOffset}) to a prospect who has not`,
    `replied to an earlier outreach email. Write ${stepTone}. Same rules as the original: under 150`,
    "words, weave in at least one concrete fact from the numbered list naturally into the prose (list",
    "which indexes you used separately in the citedFactIndexes JSON field — that field is metadata",
    "only, never mention it, its name, or its indexes inside the email text itself), never use generic",
    "AI-sales language or \"Dear Sir/Madam\"/\"Hope you're doing well\"-style openers, never invent facts.",
    "The body must be complete, ready-to-send prose — never include a bracketed placeholder like",
    "\"[Your Name]\" or \"[Company]\"; if you sign off, sign as \"The Vertixes Global team\". Never propose",
    "or imply a specific date/time for a call/demo/meeting — no real availability has been confirmed.",
    "Reference that this is a follow-up without being pushy. Respond with JSON matching the given schema",
    "only.",
  ].join(" ");

  const userMessage = [
    `Company: ${outreach.company.name}`,
    `Original email subject: ${outreach.subject}`,
    `Original email body: ${outreach.body}`,
    "",
    "Numbered facts (cite by index):",
    factsText || "(no facts available)",
  ].join("\n");

  const res = await ai.complete({
    task: "outreach.generate",
    systemPrompt,
    messages: [{ role: "user", content: userMessage }],
    responseSchema: followUpDraftResultSchema,
  });
  const draft = res.parsed!;
  const citedCount = draft.citedFactIndexes.filter((i) => i >= 0 && i < facts.length).length;

  return { subject: draft.subject, body: draft.body, citedCount };
}

/**
 * Processes every FollowUp row that's due. No background job runner
 * exists yet (n8n isn't wired for this until Phase 9) — call this from
 * a manually-triggered API route for now, per docs/workflows.md's n8n
 * integration boundary note that pre-n8n phases run the same steps
 * synchronously in-process.
 */
export async function runDueFollowUps() {
  const due = await db.followUp.findMany({
    where: { status: "SCHEDULED", scheduledFor: { lte: new Date() } },
    include: { outreach: { include: { lead: true, company: true, contact: true } } },
    orderBy: { scheduledFor: "asc" },
  });

  let sent = 0;
  let stopped = 0;
  let failed = 0;

  for (const fu of due) {
    if (fu.outreach.status !== "SENT" || STOP_FOLLOWUP_STATUSES.has(fu.outreach.lead.status)) {
      await db.followUp.update({
        where: { id: fu.id },
        data: { status: "STOPPED", stoppedReason: "Lead has progressed past outreach — no longer relevant." },
      });
      await logActivity({
        companyId: fu.outreach.companyId,
        leadId: fu.outreach.leadId,
        type: "FOLLOWUP_STOPPED",
        message: `Follow-up step ${fu.sequenceStep} auto-stopped for ${fu.outreach.company.name}.`,
      });
      stopped++;
      continue;
    }

    if (await hasUnsubscribed(fu.outreach.companyId)) {
      await db.followUp.update({
        where: { id: fu.id },
        data: { status: "STOPPED", stoppedReason: "Contact unsubscribed — never re-contacted." },
      });
      stopped++;
      continue;
    }

    const { remaining } = await getDailySendUsage();
    if (remaining <= 0) continue; // leave SCHEDULED, retry on the next run

    if (!fu.outreach.contact?.email) {
      await db.followUp.update({
        where: { id: fu.id },
        data: { status: "FAILED", stoppedReason: "No contact email on file." },
      });
      failed++;
      continue;
    }

    try {
      const draft = await generateFollowUpDraft(fu.outreach, fu.sequenceStep, fu.dayOffset);
      const quality = checkOutreachQuality(`${draft.subject}\n${draft.body}`, draft.citedCount);
      if (!quality.passed) throw new OutreachQualityError(quality);

      const emailProvider = getEmailProvider();
      if (!emailProvider.isConfigured()) throw new EmailProviderNotConfiguredError();

      await emailProvider.send({ to: fu.outreach.contact.email, subject: draft.subject, body: draft.body });

      await db.followUp.update({
        where: { id: fu.id },
        data: { status: "SENT", subject: draft.subject, body: draft.body, sentAt: new Date() },
      });
      await recordDailySendUsage(1);
      await logActivity({
        companyId: fu.outreach.companyId,
        leadId: fu.outreach.leadId,
        type: "FOLLOWUP_SENT",
        message: `Follow-up step ${fu.sequenceStep} sent to ${fu.outreach.contact.email} for ${fu.outreach.company.name}.`,
      });
      sent++;
    } catch (err) {
      const message = err instanceof Error ? err.message : "Follow-up send failed.";
      await db.followUp.update({ where: { id: fu.id }, data: { status: "FAILED", stoppedReason: message } });
      await logActivity({
        companyId: fu.outreach.companyId,
        leadId: fu.outreach.leadId,
        type: "FOLLOWUP_FAILED",
        message: `Follow-up step ${fu.sequenceStep} failed for ${fu.outreach.company.name}: ${message}`,
      });
      failed++;
    }
  }

  return { processed: due.length, sent, stopped, failed };
}

