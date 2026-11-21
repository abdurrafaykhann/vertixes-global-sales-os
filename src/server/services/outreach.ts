import { db } from "@/server/db";
import type { Prisma } from "@prisma/client";
import { getAIProvider } from "@/server/providers/get-ai-provider";
import { pickEmailProviderForSend } from "@/server/providers/get-email-provider";
import { EmailProviderNotConfiguredError } from "@/server/providers/email-provider";
import { hasAnyEmailAccounts, recordAccountSend, pickSendingAccount } from "./email-accounts";
import { getLatestResearchBundle } from "./research-retrieval";
import { checkOutreachQuality, type QualityCheckResult } from "./outreach-quality";
import { logActivity } from "./activity";
import { audit } from "./audit";
import { isFollowUpAutoSendEnabled } from "./safety-switches";
import { assertCanSend, evaluateGate, sendViaGate } from "./send-gate";
import {
  getDailySendUsage,
  recordDailySendUsage,
  getFollowUpDayOffsets,
  getOutreachTraining,
} from "./settings";
import { followUpDraftResultSchema } from "@/lib/validation/outreach";
import { hasUnsubscribed } from "./conversations";
import { normalizeMessageId } from "./inbox/threading";
import { buildStrategistContext, runOutreachStrategist } from "./outreach-strategist";
import { generateOutreachVariants, buildOutreachFactsList, finalizeOutreachBody } from "./outreach-variants";
import { checkOutreachQualityAI } from "./outreach-qc";
import type { QcResult } from "@/lib/validation/outreach-strategist";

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

// Distinct from OutreachQualityError (the cheap, deterministic regex
// gate) — this is a REJECT from the AI-reviewed Outreach Quality
// Control pass (docs/workflows.md §Outreach Quality Control). Thrown
// before anything is ever written to the database, same guarantee as
// the regex gate: a non-compliant draft never reaches Pending Approval.
export class OutreachQcRejectedError extends Error {
  constructor(public readonly qc: QcResult) {
    super(`Draft rejected by Outreach Quality Control: ${qc.reasons.join("; ") || "failed one or more checks."}`);
    this.name = "OutreachQcRejectedError";
  }
}

// Lead statuses at or beyond a genuine reply/advance — a follow-up
// scheduled before this happened is no longer relevant. Real inbound
// reply detection arrives with Phase 7 (Conversation Intelligence);
// until then, a lead status that has moved this far forward is the
// honest signal available that something already happened.
export const STOP_FOLLOWUP_STATUSES = new Set([
  "REPLIED",
  "QUALIFIED_CONVERSATION",
  "MEETING",
  "PROPOSAL",
  "NEGOTIATION",
  "WON",
  "LOST",
]);

function buildFactsList(bundle: NonNullable<Awaited<ReturnType<typeof getLatestResearchBundle>>>) {
  return buildOutreachFactsList(bundle);
}

function pickContact(contacts: { id: string; email: string | null }[]) {
  return contacts.find((c) => c.email) ?? contacts[0];
}

/**
 * Generates (or regenerates) the single Outreach draft for an
 * Opportunity — one row per Opportunity forever (unique constraint),
 * which is the duplicate-outreach-prevention mechanism: an Opportunity
 * already sent can never get a second draft.
 *
 * Full chain, per docs/workflows.md §Outreach Strategist: LEAD →
 * RESEARCH → SIGNAL → OPPORTUNITY → VERTIXES SOLUTION → OUTREACH
 * STRATEGY → 3 scored candidate EMAILs → QUALITY CONTROL (regex, then
 * AI-reviewed) → HUMAN APPROVAL → SEND. Throws OutreachQualityError or
 * OutreachQcRejectedError — and writes nothing at all — if either gate
 * fails, so a non-compliant draft can never reach Pending Approval.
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

  // --- SIGNAL/OPPORTUNITY/SOLUTION — the Outreach Strategist ---
  const ctx = await buildStrategistContext(opportunity);
  const strategy = await runOutreachStrategist(opportunity.company, ctx);

  // --- 3 scored candidate EMAILs, best one selected ---
  const training = await getOutreachTraining();
  const { facts, text: factsText } = buildOutreachFactsList(ctx.bundle);
  const generation = await generateOutreachVariants(opportunity.company, strategy, ctx, factsText, training);
  const selected = generation.variants[generation.selectedIndex] ?? generation.variants[0];
  const citedFacts = selected.citedFactIndexes.filter((i) => i >= 0 && i < facts.length).map((i) => facts[i]);

  // Deterministic backstop for the sign-off and meeting link — never
  // relies solely on the model having followed those two instructions.
  const finalBody = finalizeOutreachBody(selected.body, ctx.calBookingUrl, training.signOff);

  // --- QUALITY CONTROL: deterministic gate first (cheap), then AI-reviewed ---
  const quality = checkOutreachQuality(`${selected.subject}\n${finalBody}`, citedFacts.length, training.extraBannedPhrases);
  if (!quality.passed) throw new OutreachQualityError(quality);

  const qc = await checkOutreachQualityAI(
    opportunity.companyId,
    strategy,
    selected.subject,
    finalBody,
    citedFacts,
    ctx.contact?.name ? ctx.contact.name.split(" ")[0] : null,
  );
  if (!qc.passed) throw new OutreachQcRejectedError(qc);

  const contact = pickContact(opportunity.company.contacts);

  // --- Persist everything together — nothing above this line is ever written on a REJECT ---
  const outreach = await db.$transaction(async (tx) => {
    const data = {
      leadId: opportunity.leadId!,
      companyId: opportunity.companyId,
      contactId: contact?.id,
      status: "PENDING_APPROVAL" as const,
      subject: selected.subject,
      body: finalBody,
      citedFacts,
      angle: selected.angle,
      framework: selected.framework,
      subjectCandidates: generation.subjectCandidates as Prisma.InputJsonValue,
      rejectionReason: null,
    };

    const row = await tx.outreach.upsert({
      where: { opportunityId },
      create: { opportunityId, ...data },
      update: data,
    });

    await tx.outreachStrategy.upsert({
      where: { outreachId: row.id },
      create: { outreachId: row.id, ...strategy },
      update: { ...strategy },
    });

    await tx.outreachVariant.deleteMany({ where: { outreachId: row.id } });
    await tx.outreachVariant.createMany({
      data: generation.variants.map((v, i) => ({
        outreachId: row.id,
        angle: v.angle,
        framework: v.framework,
        subject: v.subject,
        body: v.body,
        score: v.score,
        scoreReasoning: v.scoreReasoning,
        selected: i === generation.selectedIndex,
      })),
    });

    await tx.outreachQualityCheck.upsert({
      where: { outreachId: row.id },
      create: { outreachId: row.id, passed: qc.passed, dimensions: qc.dimensions as Prisma.InputJsonValue, reasons: qc.reasons },
      update: { passed: qc.passed, dimensions: qc.dimensions as Prisma.InputJsonValue, reasons: qc.reasons },
    });

    return row;
  });

  await logActivity({
    companyId: opportunity.companyId,
    leadId: opportunity.leadId,
    type: "OUTREACH_DRAFTED",
    message: `Outreach draft ${existing ? "regenerated" : "generated"} for ${opportunity.company.name} (${selected.angle}/${selected.framework}, confidence ${strategy.confidence}).`,
  });

  return outreach;
}

export async function updateOutreachDraft(id: string, input: { subject?: string; body?: string }) {
  const outreach = await db.outreach.findUnique({ where: { id } });
  if (!outreach) throw new Error("Outreach not found");
  if (outreach.status === "SENT") throw new Error("This outreach has already been sent and cannot be edited.");

  const subject = input.subject ?? outreach.subject;
  const body = input.body ?? outreach.body;

  const training = await getOutreachTraining();
  const quality = checkOutreachQuality(`${subject}\n${body}`, outreach.citedFacts.length, training.extraBannedPhrases);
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

  const approvalTraining = await getOutreachTraining();
  const quality = checkOutreachQuality(
    `${outreach.subject}\n${outreach.body}`,
    outreach.citedFacts.length,
    approvalTraining.extraBannedPhrases,
  );
  if (!quality.passed) throw new OutreachQualityError(quality);

  // SendGate pre-flight BEFORE any state change: a suppressed recipient or missing
  // compliance config must not leave the draft stuck in APPROVED (audit F-05).
  // A campaign's window and daily cap don't make an approval wrong, they only decide WHEN it may go:
  // approving outside the window records the approval and queues the send for the scheduler.
  // Everything else (suppression, kill switch, paused campaign, compliance) still refuses outright.
  let queuedReason: string | null = null;
  if (outreach.contact?.email) {
    const req = {
      kind: "OUTREACH" as const,
      to: outreach.contact.email,
      companyId: outreach.companyId,
      approvedByUserId: userId,
      campaignId: outreach.campaignId,
    };
    if (outreach.campaignId) {
      const decision = await evaluateGate(req);
      if (!decision.allowed) {
        if (decision.code === "OUTSIDE_SEND_WINDOW" || decision.code === "CAMPAIGN_CAP_REACHED") queuedReason = decision.reason;
        else await assertCanSend(req); // refuses, with an audit entry
      }
    } else {
      await assertCanSend(req);
    }
  }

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
  await audit({
    actor: "USER",
    userId,
    action: "outreach.approve",
    entityType: "Outreach",
    entityId: id,
    detail: { companyId: outreach.companyId, subject: outreach.subject },
  });

  if (queuedReason) {
    await logActivity({
      companyId: outreach.companyId,
      leadId: outreach.leadId,
      type: "NOTE",
      message: `Outreach to ${outreach.company.name} approved and queued: ${queuedReason}`,
    });
    return db.outreach.findUniqueOrThrow({ where: { id } });
  }

  return deliverApprovedOutreach(outreach, userId);
}

type DeliverableOutreach = Prisma.OutreachGetPayload<{ include: { contact: true; company: true; lead: true } }>;

/**
 * Sends an APPROVED outreach: straight after approval, or, for a campaign email that was approved outside
 * its sending window, later from the scheduler (sendQueuedCampaignOutreach). The gate is re-checked here.
 */
async function deliverApprovedOutreach(outreach: DeliverableOutreach, userId: string) {
  const id = outreach.id;
  if (!outreach.contact?.email) {
    throw new Error("Approved, but there is no contact email on file — add one before it can be sent.");
  }

  if (await hasUnsubscribed(outreach.companyId)) {
    throw new Error("This company has an unsubscribe on file — sending is blocked and enforced at the send layer.");
  }

  const usingAccounts = await hasAnyEmailAccounts();
  if (!usingAccounts) {
    const { remaining } = await getDailySendUsage();
    if (remaining <= 0) {
      throw new Error("Approved, but today's daily send limit has been reached — it will send once the limit resets.");
    }
  }

  const { provider: emailProvider, accountId } = await pickEmailProviderForSend();
  if (!emailProvider.isConfigured()) {
    throw new EmailProviderNotConfiguredError();
  }

  let sentMessageId: string | null = null;
  try {
    const result = await sendViaGate({
      kind: "OUTREACH",
      to: outreach.contact.email,
      companyId: outreach.companyId,
      approvedByUserId: userId,
      campaignId: outreach.campaignId,
      provider: emailProvider,
      message: { to: outreach.contact.email, subject: outreach.subject, body: outreach.body },
    });
    // Kept so a reply can be threaded by In-Reply-To / References instead of guessed from the sender.
    sentMessageId = normalizeMessageId(result.messageId);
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
    data: { status: "SENT", sentAt, emailAccountId: accountId, sentMessageId },
  });
  if (accountId) await recordAccountSend(accountId);
  else await recordDailySendUsage(1);
  await logActivity({
    companyId: outreach.companyId,
    leadId: outreach.leadId,
    type: "OUTREACH_SENT",
    message: `Outreach sent to ${outreach.contact.email} for ${outreach.company.name}.`,
  });
  await audit({
    actor: "USER",
    userId,
    action: "outreach.send",
    entityType: "Outreach",
    entityId: id,
    detail: { to: outreach.contact.email, emailAccountId: accountId ?? null, companyId: outreach.companyId },
  });

  if (!STOP_FOLLOWUP_STATUSES.has(outreach.lead.status) && outreach.lead.status !== "OUTREACH") {
    await db.lead.update({ where: { id: outreach.leadId }, data: { status: "OUTREACH" } });
  }

  // Campaign mail follows the campaign's own sequence (scheduled by the campaign runner), not the global Day 3/7/14.
  if (!updated.campaignId) await scheduleFollowUps(updated.id, sentAt);

  return updated;
}

/** Sends a campaign email that was approved earlier and queued because the window or cap was closed. */
export async function sendQueuedCampaignOutreach(id: string) {
  const outreach = await db.outreach.findUnique({ where: { id }, include: { contact: true, company: true, lead: true } });
  if (!outreach || outreach.status !== "APPROVED" || !outreach.approvedById || !outreach.campaignId) {
    throw new Error("This is not an approved, queued campaign email.");
  }
  return deliverApprovedOutreach(outreach, outreach.approvedById);
}

export function listOutreach() {
  return db.outreach.findMany({
    orderBy: { createdAt: "desc" },
    include: {
      company: true,
      contact: true,
      opportunity: true,
      followUps: true,
      strategy: true,
      variants: { orderBy: { score: "desc" } },
      qualityCheck: true,
    },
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

export async function generateFollowUpDraft(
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
    // Campaign follow-ups are reviewed and sent by the campaign runner under their own rules.
    where: { status: "SCHEDULED", scheduledFor: { lte: new Date() }, campaignId: null },
    include: { outreach: { include: { lead: true, company: true, contact: true } } },
    orderBy: { scheduledFor: "asc" },
  });

  let sent = 0;
  let stopped = 0;
  let failed = 0;
  let skippedAutoSendOff = 0;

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

    // M0 safety gate (audit F-01): a follow-up is AI-written AND sent in one step with
    // no human review, which breaks the "authorize before sending" rule. Until the
    // review-queue flow ships (M6), unreviewed auto-send is OFF unless explicitly enabled.
    if (!isFollowUpAutoSendEnabled()) {
      skippedAutoSendOff++;
      continue; // leave SCHEDULED
    }

    // Gate pre-flight (suppression, compliance config, approval rule). Permanent blocks
    // stop the follow-up; a fixable config gap leaves it SCHEDULED to retry later.
    if (fu.outreach.contact?.email) {
      const decision = await evaluateGate({
        kind: "FOLLOWUP",
        to: fu.outreach.contact.email,
        companyId: fu.outreach.companyId,
        approvedByUserId: null,
      });
      if (!decision.allowed) {
        if (decision.code === "SUPPRESSED" || decision.code === "COMPANY_UNSUBSCRIBED") {
          await db.followUp.update({
            where: { id: fu.id },
            data: { status: "STOPPED", stoppedReason: decision.reason },
          });
          stopped++;
        }
        continue;
      }
    }

    const usingAccounts = await hasAnyEmailAccounts();
    if (!usingAccounts) {
      const { remaining } = await getDailySendUsage();
      if (remaining <= 0) continue; // leave SCHEDULED, retry on the next run
    } else if (!(await pickSendingAccount())) {
      continue; // every inbox is at its daily limit — leave SCHEDULED, retry on the next run
    }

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
      const followUpTraining = await getOutreachTraining();
      const quality = checkOutreachQuality(
        `${draft.subject}\n${draft.body}`,
        draft.citedCount,
        followUpTraining.extraBannedPhrases,
      );
      if (!quality.passed) throw new OutreachQualityError(quality);

      const { provider: emailProvider, accountId } = await pickEmailProviderForSend();
      if (!emailProvider.isConfigured()) throw new EmailProviderNotConfiguredError();

      const result = await sendViaGate({
        kind: "FOLLOWUP",
        to: fu.outreach.contact.email,
        companyId: fu.outreach.companyId,
        approvedByUserId: null, // unreviewed: the gate itself requires FOLLOWUP_AUTOSEND_ENABLED
        provider: emailProvider,
        message: { to: fu.outreach.contact.email, subject: draft.subject, body: draft.body },
      });

      await db.followUp.update({
        where: { id: fu.id },
        data: { status: "SENT", subject: draft.subject, body: draft.body, sentAt: new Date(), sentMessageId: normalizeMessageId(result.messageId) },
      });
      if (accountId) await recordAccountSend(accountId);
      else await recordDailySendUsage(1);
      await logActivity({
        companyId: fu.outreach.companyId,
        leadId: fu.outreach.leadId,
        type: "FOLLOWUP_SENT",
        message: `Follow-up step ${fu.sequenceStep} sent to ${fu.outreach.contact.email} for ${fu.outreach.company.name}.`,
      });
      await audit({
        actor: "SYSTEM",
        action: "followup.auto_send",
        entityType: "FollowUp",
        entityId: fu.id,
        detail: { to: fu.outreach.contact.email, sequenceStep: fu.sequenceStep, emailAccountId: accountId ?? null },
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

  return { processed: due.length, sent, stopped, failed, skippedAutoSendOff };
}

export { isFollowUpAutoSendEnabled };

