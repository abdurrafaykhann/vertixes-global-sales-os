import { db } from "@/server/db";
import { pickEmailProviderForSend } from "@/server/providers/get-email-provider";
import type { EmailProvider } from "@/server/providers/email-provider";
import type { Audience } from "@/lib/validation/outreach-campaigns";
import { recordAccountSend } from "../email-accounts";
import { generateFollowUpDraft, generateOutreachDraft, sendQueuedCampaignOutreach } from "../outreach";
import { checkOutreachQuality } from "../outreach-quality";
import { evaluateGate } from "../send-gate";
import { getOutreachTraining, recordDailySendUsage } from "../settings";
import { previewAudience } from "./audience";
import { deliverFollowUp, FOLLOW_UP_INCLUDE, RUN_LEVEL_BLOCKS, stopFollowUp, stopReason, type DeliveryCounters } from "./follow-up-delivery";
import { isKillSwitchOn } from "./kill-switch";
import { firstNameOf, nextWindowOpen, renderTemplate, templateFingerprint, type SendWindow } from "./policy";

/**
 * The outreach runner. One "tick" moves outreach forward: every ACTIVE campaign (first emails, follow-up
 * sequence) and the global Day 3/7/14 follow-ups. It is called by the scheduled maintenance workflow, needs no
 * manual button, and is safe to run twice at once (follow-up rows are unique per step and claimed before
 * sending). A tick never sends anything SendGate would refuse: every send goes through sendViaGate, which
 * re-checks the kill switch, window, cap, suppression and approval, and there is no setting that lets
 * unreviewed AI-written mail through.
 *
 * Approval rules enforced here, per step mode:
 *   REVIEW_EACH            the follow-up must have reviewStatus APPROVED by a person
 *   PRE_APPROVED_TEMPLATE  the step's wording must carry a person's approval of its CURRENT text, and the
 *                          message is that wording with only whitelisted variables filled from stored facts
 * Global (non-campaign) follow-ups are always REVIEW_EACH. The first email (step 0) is always reviewed
 * message-by-message via the existing outreach approval.
 */

/** Drafting is AI work; keep each tick's share small so a tick stays well inside the function time limit. */
export const DRAFTS_PER_TICK = 5;
/** Follow-up drafts are generated this far ahead of their send time so a person can review them first. */
export const DRAFT_AHEAD_MS = 24 * 60 * 60 * 1000;
export { CLAIM_STALE_MS } from "./follow-up-delivery";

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

export interface TickSummary extends DeliveryCounters {
  campaigns: number;
  killSwitch: boolean;
  firstDraftsCreated: number;
  firstDraftFailures: number;
  queuedFirstEmailsSent: number;
  followUpsScheduled: number;
  followUpsDrafted: number;
  followUpDraftFailures: number;
  awaitingReview: number;
  templateNotApproved: number;
}

export const emptySummary = (): TickSummary => ({
  campaigns: 0, killSwitch: false, firstDraftsCreated: 0, firstDraftFailures: 0, queuedFirstEmailsSent: 0,
  followUpsScheduled: 0, followUpsDrafted: 0, followUpDraftFailures: 0, followUpsSent: 0,
  awaitingReview: 0, templateNotApproved: 0, waiting: 0, stopped: 0, failed: 0, retried: 0,
});

type CampaignWithSteps = NonNullable<Awaited<ReturnType<typeof loadActive>>>[number];
type Step = CampaignWithSteps["steps"][number];
const loadActive = () => db.outreachCampaign.findMany({ where: { status: "ACTIVE" }, include: { steps: { orderBy: { stepIndex: "asc" } } } });

const windowOf = (c: CampaignWithSteps): SendWindow => ({ timezone: c.timezone, days: c.sendDays, startHour: c.windowStartHour, endHour: c.windowEndHour });

/**
 * Which follow-ups a pass looks at: one campaign's (with its steps and approval modes), or the global
 * sequence (no campaign, every follow-up reviewed per message).
 */
interface Scope {
  campaignId: string | null;
  steps: Step[] | null;
}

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
      const scope: Scope = { campaignId: c.id, steps: c.steps };
      await draftUpcomingFollowUps(scope, deps, summary);
      await sendDueFollowUps(scope, deps, summary);
    } catch (err) {
      summary.failed++;
      console.error(`Outreach campaign ${c.id} tick failed:`, err);
    }
  }
  return summary;
}

/**
 * The global Day 3/7/14 follow-ups (those that belong to no campaign): drafted ahead into the review queue,
 * sent only after a person approves that text, inside the default sending window, through SendGate.
 */
export async function runLegacyFollowUpTick(deps: RunnerDeps = defaultRunnerDeps): Promise<TickSummary> {
  const summary = emptySummary();
  if (await isKillSwitchOn()) {
    summary.killSwitch = true;
    return summary;
  }
  const scope: Scope = { campaignId: null, steps: null };
  try {
    await draftUpcomingFollowUps(scope, deps, summary);
    await sendDueFollowUps(scope, deps, summary);
  } catch (err) {
    summary.failed++;
    console.error("Follow-up tick failed:", err);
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
      if (RUN_LEVEL_BLOCKS.includes(decision.code)) {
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

async function draftUpcomingFollowUps(scope: Scope, deps: RunnerDeps, summary: TickSummary) {
  const reviewStepIds = scope.steps ? scope.steps.filter((s) => s.stepIndex > 0 && s.approvalMode === "REVIEW_EACH").map((s) => s.id) : null;
  if (reviewStepIds && reviewStepIds.length === 0) return;
  const now = deps.now();
  const todo = await db.followUp.findMany({
    where: {
      campaignId: scope.campaignId,
      status: "SCHEDULED",
      reviewStatus: "NOT_REQUIRED",
      body: null,
      ...(reviewStepIds ? { stepId: { in: reviewStepIds } } : {}),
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
      console.warn(`Follow-up ${fu.id} not drafted:`, err instanceof Error ? err.message : err);
    }
  }
}

// ───────────────────────────────────────── 5. send what is due and allowed ─────────────────────────────────────────

async function sendDueFollowUps(scope: Scope, deps: RunnerDeps, summary: TickSummary) {
  const now = deps.now();
  const due = await db.followUp.findMany({
    where: { campaignId: scope.campaignId, status: "SCHEDULED", scheduledFor: { lte: now } },
    include: FOLLOW_UP_INCLUDE,
    orderBy: { scheduledFor: "asc" },
  });

  for (const fu of due) {
    const o = fu.outreach;

    const why = await stopReason(fu);
    if (why) {
      await stopFollowUp(fu.id, why, summary);
      continue;
    }

    const step = scope.steps ? scope.steps.find((s) => s.id === fu.stepId) : null;
    if (scope.steps && !step) {
      await stopFollowUp(fu.id, "This step was removed from the campaign.", summary);
      continue;
    }
    if (!o.contact?.email) {
      await stopFollowUp(fu.id, "No contact email on file.", summary);
      continue;
    }

    // Work out the exact text to send and the person whose approval covers it.
    let subject: string;
    let body: string;
    let approver: string | null;
    const mode = step?.approvalMode ?? "REVIEW_EACH";
    if (mode === "REVIEW_EACH" || !step) {
      if (fu.reviewStatus !== "APPROVED" || !fu.subject || !fu.body) {
        summary.awaitingReview++;
        continue;
      }
      subject = fu.subject;
      body = fu.body;
      approver = fu.approvedById;
    } else {
      const current = templateFingerprint(step.subjectTemplate ?? "", step.bodyTemplate ?? "");
      if (!step.templateApprovedById || step.templateApprovedHash !== current) {
        summary.templateNotApproved++;
        continue;
      }
      const vars = { firstName: firstNameOf(o.contact.name), companyName: o.company.name };
      const s = renderTemplate(step.subjectTemplate ?? "", vars);
      const b = renderTemplate(step.bodyTemplate ?? "", vars);
      if (!s.ok || !b.ok) {
        const missing = [...new Set([...(s.ok ? [] : s.missing), ...(b.ok ? [] : b.missing)])];
        await stopFollowUp(fu.id, `Not sent: no real value on file for ${missing.map((m) => `{{${m}}}`).join(", ")}, and these messages never guess.`, summary);
        continue;
      }
      subject = s.text;
      body = b.text;
      approver = step.templateApprovedById;
    }
    if (!approver) {
      summary.awaitingReview++; // never send without an approver on record
      continue;
    }

    const outcome = await deliverFollowUp({ fu, subject, body, approver, campaignId: scope.campaignId, mode, deps, counters: summary });
    if (outcome === "waiting-all") return; // a run-level reason (window, cap, kill switch, no inbox): the rest wait too
  }
}
