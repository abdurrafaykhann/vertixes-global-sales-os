import { db } from "@/server/db";
import { EmailAccountsExhaustedError, pickEmailProviderForSend } from "@/server/providers/get-email-provider";
import { EmailProviderNotConfiguredError, type EmailProvider } from "@/server/providers/email-provider";
import type { Audience } from "@/lib/validation/outreach-campaigns";
import { logActivity } from "../activity";
import { audit } from "../audit";
import { hasUnsubscribed } from "../conversations";
import { normalizeMessageId } from "../inbox/threading";
import { recordAccountSend } from "../email-accounts";
import { generateFollowUpDraft, generateOutreachDraft, sendQueuedCampaignOutreach, STOP_FOLLOWUP_STATUSES } from "../outreach";
import { checkOutreachQuality } from "../outreach-quality";
import { evaluateGate, sendViaGate, SendBlockedError, type BlockCode } from "../send-gate";
import { getOutreachTraining, recordDailySendUsage } from "../settings";
import { previewAudience } from "./audience";
import { isKillSwitchOn } from "./kill-switch";
import { firstNameOf, nextWindowOpen, renderTemplate, templateFingerprint, type SendWindow } from "./policy";

/**
 * The campaign runner: one "tick" moves every ACTIVE campaign forward. It is called by the scheduled
 * maintenance workflow and is safe to run twice at once (follow-up rows are unique per step and claimed
 * before sending). A tick never sends anything the SendGate would refuse: every send goes through
 * sendViaGate, which re-checks the kill switch, campaign status, window, cap, suppression and approval.
 *
 * Approval rules enforced here, per step mode:
 *   REVIEW_EACH            the follow-up must have reviewStatus APPROVED by a person
 *   PRE_APPROVED_TEMPLATE  the step's wording must carry a person's approval of its CURRENT text, and the
 *                          message is that wording with only whitelisted variables filled from stored facts
 * The first email (step 0) is always reviewed message-by-message via the existing outreach approval.
 */

/** Drafting is AI work; keep each tick's share small so a tick stays well inside the function time limit. */
export const DRAFTS_PER_TICK = 5;
/** Follow-up drafts are generated this far ahead of their send time so a person can review them first. */
export const DRAFT_AHEAD_MS = 24 * 60 * 60 * 1000;
/** A claim older than this is assumed to belong to a worker that died mid-send. */
export const CLAIM_STALE_MS = 10 * 60 * 1000;

export interface RunnerDeps {
  now: () => Date;
  generateFirstDraft: (opportunityId: string) => Promise<unknown>;
  generateFollowUpDraft: typeof generateFollowUpDraft;
  sendQueuedFirstEmail: (outreachId: string) => Promise<unknown>;
  pickProvider: () => Promise<{ provider: EmailProvider; accountId: string | null }>;
  recordSend: (accountId: string | null) => Promise<void>;
}

export const defaultRunnerDeps: RunnerDeps = {
  now: () => new Date(),
  generateFirstDraft: generateOutreachDraft,
  generateFollowUpDraft,
  sendQueuedFirstEmail: sendQueuedCampaignOutreach,
  pickProvider: pickEmailProviderForSend,
  recordSend: async (accountId) => {
    if (accountId) await recordAccountSend(accountId);
    else await recordDailySendUsage(1);
  },
};

export interface TickSummary {
  campaigns: number;
  killSwitch: boolean;
  firstDraftsCreated: number;
  firstDraftFailures: number;
  queuedFirstEmailsSent: number;
  followUpsScheduled: number;
  followUpsDrafted: number;
  followUpDraftFailures: number;
  followUpsSent: number;
  awaitingReview: number;
  templateNotApproved: number;
  waiting: number;
  stopped: number;
  failed: number;
}

const emptySummary = (): TickSummary => ({
  campaigns: 0, killSwitch: false, firstDraftsCreated: 0, firstDraftFailures: 0, queuedFirstEmailsSent: 0,
  followUpsScheduled: 0, followUpsDrafted: 0, followUpDraftFailures: 0, followUpsSent: 0,
  awaitingReview: 0, templateNotApproved: 0, waiting: 0, stopped: 0, failed: 0,
});

type CampaignWithSteps = NonNullable<Awaited<ReturnType<typeof loadActive>>>[number];
const loadActive = () => db.outreachCampaign.findMany({ where: { status: "ACTIVE" }, include: { steps: { orderBy: { stepIndex: "asc" } } } });

const windowOf = (c: CampaignWithSteps): SendWindow => ({ timezone: c.timezone, days: c.sendDays, startHour: c.windowStartHour, endHour: c.windowEndHour });

/** Reasons that apply to the whole campaign right now: stop trying the rest of this campaign's sends. */
const CAMPAIGN_LEVEL_BLOCKS: BlockCode[] = ["OUTSIDE_SEND_WINDOW", "CAMPAIGN_CAP_REACHED", "KILL_SWITCH", "CAMPAIGN_NOT_ACTIVE", "COMPLIANCE_NOT_CONFIGURED"];
/** Reasons that are about this one recipient and will never clear: stop the follow-up for good. */
const PERMANENT_BLOCKS: BlockCode[] = ["SUPPRESSED", "COMPANY_UNSUBSCRIBED", "INVALID_RECIPIENT"];

export async function runCampaignTick(deps: RunnerDeps = defaultRunnerDeps): Promise<TickSummary> {
  const summary = emptySummary();
  // With the kill switch on, the tick does nothing at all: no drafting (AI cost), no scheduling, no sending.
  if (await isKillSwitchOn()) {
    summary.killSwitch = true;
    return summary;
  }
  const campaigns = await loadActive();
  summary.campaigns = campaigns.length;
  for (const c of campaigns) {
    // One campaign failing must not stop the others.
    try {
      await enrollFirstEmails(c, deps, summary);
      await sendQueuedFirstEmails(c, deps, summary);
      await scheduleFollowUps(c, summary);
      await draftUpcomingFollowUps(c, deps, summary);
      await sendDueFollowUps(c, deps, summary);
    } catch (err) {
      summary.failed++;
      console.error(`Outreach campaign ${c.id} tick failed:`, err);
    }
  }
  return summary;
}

// ─────────────────────────── 1. first emails: draft into the review queue ───────────────────────────

async function enrollFirstEmails(c: CampaignWithSteps, deps: RunnerDeps, summary: TickSummary) {
  const preview = await previewAudience(c.audience as Audience, { excludeCampaignId: c.id });
  const enrolled = new Set((await db.outreach.findMany({ where: { campaignId: c.id }, select: { opportunityId: true } })).map((o) => o.opportunityId));
  let budget = DRAFTS_PER_TICK;

  for (const member of preview.eligible) {
    if (budget <= 0) break;
    if (enrolled.has(member.opportunityId)) continue;
    try {
      const existing = await db.outreach.findUnique({ where: { opportunityId: member.opportunityId } });
      if (existing) {
        // An existing draft that hasn't gone out and isn't in another campaign can be adopted; anything else is left alone.
        if (existing.campaignId === null && existing.status !== "SENT") {
          await db.outreach.update({ where: { id: existing.id }, data: { campaignId: c.id, stepIndex: 0 } });
          summary.firstDraftsCreated++;
        }
        continue;
      }
      budget--;
      await deps.generateFirstDraft(member.opportunityId);
      await db.outreach.update({ where: { opportunityId: member.opportunityId }, data: { campaignId: c.id, stepIndex: 0 } });
      summary.firstDraftsCreated++;
    } catch (err) {
      // e.g. the quality gate rejected the draft: nothing was written, and the next tick may try again.
      summary.firstDraftFailures++;
      console.warn(`Campaign ${c.id}: first email for ${member.companyName} not drafted:`, err instanceof Error ? err.message : err);
    }
  }
}

// ─────────────────── 2. first emails approved outside the window: send when it opens ───────────────────

async function sendQueuedFirstEmails(c: CampaignWithSteps, deps: RunnerDeps, summary: TickSummary) {
  const queued = await db.outreach.findMany({
    where: { campaignId: c.id, status: "APPROVED", approvedById: { not: null } },
    include: { contact: true },
    orderBy: { approvedAt: "asc" },
  });
  for (const o of queued) {
    if (!o.contact?.email) continue;
    const decision = await evaluateGate({ kind: "OUTREACH", to: o.contact.email, companyId: o.companyId, approvedByUserId: o.approvedById, campaignId: c.id, now: deps.now() });
    if (!decision.allowed) {
      if (CAMPAIGN_LEVEL_BLOCKS.includes(decision.code)) {
        summary.waiting++;
        return;
      }
      continue; // a per-recipient block: the existing send path will surface it; leave it for a person
    }
    try {
      await deps.sendQueuedFirstEmail(o.id);
      summary.queuedFirstEmailsSent++;
    } catch (err) {
      summary.failed++;
      console.warn(`Campaign ${c.id}: queued email ${o.id} failed:`, err instanceof Error ? err.message : err);
    }
  }
}

// ──────────────────────────── 3. follow-ups follow the campaign's own sequence ────────────────────────────

async function scheduleFollowUps(c: CampaignWithSteps, summary: TickSummary) {
  const later = c.steps.filter((s) => s.stepIndex > 0);
  if (later.length === 0) return;
  const sent = await db.outreach.findMany({
    where: { campaignId: c.id, status: "SENT", sentAt: { not: null } },
    select: { id: true, sentAt: true },
  });
  const win = windowOf(c);
  for (const o of sent) {
    const sentAt = o.sentAt!;
    const rows = later.map((s) => {
      const due = new Date(sentAt.getTime() + s.dayOffset * 24 * 60 * 60 * 1000);
      return {
        outreachId: o.id,
        campaignId: c.id,
        stepId: s.id,
        sequenceStep: s.stepIndex,
        dayOffset: s.dayOffset,
        // Land inside the sending window rather than at an arbitrary hour.
        scheduledFor: nextWindowOpen(due, win) ?? due,
        status: "SCHEDULED" as const,
      };
    });
    // The (outreachId, stepId) unique index makes this idempotent: repeats and overlapping ticks add nothing.
    const res = await db.followUp.createMany({ data: rows, skipDuplicates: true });
    summary.followUpsScheduled += res.count;
  }
}

// ───────────────────── 4. REVIEW_EACH follow-ups: draft ahead of time into the review queue ─────────────────────

async function draftUpcomingFollowUps(c: CampaignWithSteps, deps: RunnerDeps, summary: TickSummary) {
  const reviewStepIds = c.steps.filter((s) => s.stepIndex > 0 && s.approvalMode === "REVIEW_EACH").map((s) => s.id);
  if (reviewStepIds.length === 0) return;
  const now = deps.now();
  const todo = await db.followUp.findMany({
    where: {
      campaignId: c.id,
      status: "SCHEDULED",
      reviewStatus: "NOT_REQUIRED",
      body: null,
      stepId: { in: reviewStepIds },
      scheduledFor: { lte: new Date(now.getTime() + DRAFT_AHEAD_MS) },
    },
    include: { outreach: { include: { company: true } } },
    orderBy: { scheduledFor: "asc" },
    take: DRAFTS_PER_TICK,
  });
  const training = await getOutreachTraining();
  for (const fu of todo) {
    try {
      const draft = await deps.generateFollowUpDraft(fu.outreach, fu.sequenceStep, fu.dayOffset);
      const quality = checkOutreachQuality(`${draft.subject}\n${draft.body}`, draft.citedCount, training.extraBannedPhrases);
      if (!quality.passed) throw new Error("the draft failed the quality filter");
      await db.followUp.update({
        where: { id: fu.id },
        data: { subject: draft.subject, body: draft.body, draftedAt: now, reviewStatus: "PENDING_REVIEW" },
      });
      summary.followUpsDrafted++;
    } catch (err) {
      summary.followUpDraftFailures++;
      console.warn(`Campaign ${c.id}: follow-up ${fu.id} not drafted:`, err instanceof Error ? err.message : err);
    }
  }
}

// ───────────────────────────────────────── 5. send what is due and allowed ─────────────────────────────────────────

async function stop(id: string, reason: string, summary: TickSummary) {
  await db.followUp.update({ where: { id }, data: { status: "STOPPED", stoppedReason: reason, claimedAt: null } });
  summary.stopped++;
}

async function sendDueFollowUps(c: CampaignWithSteps, deps: RunnerDeps, summary: TickSummary) {
  const now = deps.now();
  const due = await db.followUp.findMany({
    where: { campaignId: c.id, status: "SCHEDULED", scheduledFor: { lte: now } },
    include: {
      outreach: {
        include: {
          lead: true,
          company: true,
          contact: true,
          conversation: { include: { messages: { where: { direction: "INBOUND" }, select: { id: true }, take: 1 } } },
        },
      },
    },
    orderBy: { scheduledFor: "asc" },
  });

  for (const fu of due) {
    const o = fu.outreach;

    // Stop rules: anything that means "this person should not get another email from us".
    if (o.status !== "SENT") { await stop(fu.id, "The first email was never sent.", summary); continue; }
    if (STOP_FOLLOWUP_STATUSES.has(o.lead.status)) { await stop(fu.id, "The lead has moved on (replied, meeting booked or closed).", summary); continue; }
    if ((o.conversation?.messages.length ?? 0) > 0) { await stop(fu.id, "They replied, so no further automatic follow-ups.", summary); continue; }
    if (await hasUnsubscribed(o.companyId)) { await stop(fu.id, "Contact unsubscribed, so they are never re-contacted.", summary); continue; }

    const step = c.steps.find((s) => s.id === fu.stepId);
    if (!step) { await stop(fu.id, "This step was removed from the campaign.", summary); continue; }
    if (!o.contact?.email) { await stop(fu.id, "No contact email on file.", summary); continue; }

    // Work out the exact text to send and the person whose approval covers it.
    let subject: string;
    let body: string;
    let approver: string | null;
    if (step.approvalMode === "REVIEW_EACH") {
      if (fu.reviewStatus !== "APPROVED" || !fu.subject || !fu.body) { summary.awaitingReview++; continue; }
      subject = fu.subject;
      body = fu.body;
      approver = fu.approvedById;
    } else {
      const current = templateFingerprint(step.subjectTemplate ?? "", step.bodyTemplate ?? "");
      if (!step.templateApprovedById || step.templateApprovedHash !== current) { summary.templateNotApproved++; continue; }
      const vars = { firstName: firstNameOf(o.contact.name), companyName: o.company.name };
      const s = renderTemplate(step.subjectTemplate ?? "", vars);
      const b = renderTemplate(step.bodyTemplate ?? "", vars);
      if (!s.ok || !b.ok) {
        const missing = [...new Set([...(s.ok ? [] : s.missing), ...(b.ok ? [] : b.missing)])];
        await stop(fu.id, `Not sent: no real value on file for ${missing.map((m) => `{{${m}}}`).join(", ")}, and these messages never guess.`, summary);
        continue;
      }
      subject = s.text;
      body = b.text;
      approver = step.templateApprovedById;
    }
    if (!approver) { summary.awaitingReview++; continue; } // never send without an approver on record

    const req = { kind: "FOLLOWUP" as const, to: o.contact.email, companyId: o.companyId, approvedByUserId: approver, campaignId: c.id, now };
    const decision = await evaluateGate(req);
    if (!decision.allowed) {
      if (PERMANENT_BLOCKS.includes(decision.code)) { await stop(fu.id, decision.reason, summary); continue; }
      summary.waiting++;
      if (CAMPAIGN_LEVEL_BLOCKS.includes(decision.code)) return; // applies to everything else in this campaign too
      continue;
    }

    // Claim it so an overlapping run can't send the same message.
    const claimed = await db.followUp.updateMany({
      where: { id: fu.id, status: "SCHEDULED", OR: [{ claimedAt: null }, { claimedAt: { lt: new Date(now.getTime() - CLAIM_STALE_MS) } }] },
      data: { claimedAt: now },
    });
    if (claimed.count === 0) continue;

    try {
      const { provider, accountId } = await deps.pickProvider();
      if (!provider.isConfigured()) throw new EmailProviderNotConfiguredError();
      const result = await sendViaGate({ ...req, provider, message: { to: o.contact.email, subject, body } });
      await db.followUp.update({
        where: { id: fu.id },
        data: { status: "SENT", subject, body, sentAt: deps.now(), claimedAt: null, sentMessageId: normalizeMessageId(result.messageId) },
      });
      await deps.recordSend(accountId);
      await logActivity({ companyId: o.companyId, leadId: o.leadId, type: "FOLLOWUP_SENT", message: `Campaign follow-up (step ${fu.sequenceStep}) sent to ${o.contact.email} for ${o.company.name}.` });
      await audit({
        actor: "USER",
        userId: approver,
        action: "outreach_campaign.followup_send",
        entityType: "FollowUp",
        entityId: fu.id,
        detail: { campaignId: c.id, step: fu.sequenceStep, mode: step.approvalMode, to: o.contact.email, emailAccountId: accountId },
      });
      summary.followUpsSent++;
    } catch (err) {
      await db.followUp.update({ where: { id: fu.id }, data: { claimedAt: null } });
      if (err instanceof SendBlockedError) {
        if (PERMANENT_BLOCKS.includes(err.code)) { await stop(fu.id, err.message, summary); continue; }
        summary.waiting++;
        if (CAMPAIGN_LEVEL_BLOCKS.includes(err.code)) return;
        continue;
      }
      // No usable inbox right now (not configured, or every inbox is at its daily limit): wait, don't fail.
      if (err instanceof EmailProviderNotConfiguredError || err instanceof EmailAccountsExhaustedError) { summary.waiting++; return; }
      const message = err instanceof Error ? err.message : "Send failed.";
      await db.followUp.update({ where: { id: fu.id }, data: { status: "FAILED", stoppedReason: message } });
      await logActivity({ companyId: o.companyId, leadId: o.leadId, type: "FOLLOWUP_FAILED", message: `Campaign follow-up (step ${fu.sequenceStep}) failed for ${o.company.name}: ${message}` });
      summary.failed++;
    }
  }
}
