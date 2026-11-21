import { db } from "@/server/db";
import { audit } from "../audit";
import { logActivity } from "../activity";
import { checkOutreachQuality } from "../outreach-quality";
import { getOutreachTraining } from "../settings";

/**
 * The follow-up review queue, for campaign follow-ups and the global Day 3/7/14 sequence alike. A reviewed
 * follow-up is drafted ahead of its send time and waits here;
 * it can only ever be sent after a person approves THIS text. Editing the text withdraws any approval.
 * Approving does not send: the campaign runner sends it when it is due and the window, cap and gate allow.
 */

export class ReviewError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReviewError";
  }
}

export function listReviewQueue(campaignId?: string) {
  return db.followUp.findMany({
    where: { reviewStatus: "PENDING_REVIEW", status: "SCHEDULED", ...(campaignId ? { campaignId } : {}) },
    orderBy: { scheduledFor: "asc" },
    include: { campaign: true, outreach: { include: { company: true, contact: true } } },
  });
}

/**
 * A person-edited follow-up can't be re-checked against research facts (the citation list isn't kept), so
 * only the checks that don't need it run here: unfilled placeholders and banned generic phrases. Passing
 * `1` for the citation count switches the "must cite a fact" check off for exactly this reason.
 */
async function assertCleanText(subject: string, body: string) {
  const training = await getOutreachTraining();
  const q = checkOutreachQuality(`${subject}\n${body}`, 1, training.extraBannedPhrases);
  if (q.hasPlaceholder) throw new ReviewError('This text still contains an unfilled placeholder like "[Your Name]".');
  if (q.bannedPhraseHits.length) throw new ReviewError(`This text uses generic phrases the quality filter rejects: ${q.bannedPhraseHits.join(", ")}.`);
}

async function loadPending(id: string) {
  const fu = await db.followUp.findUnique({ where: { id }, include: { outreach: { include: { company: true } } } });
  if (!fu) throw new ReviewError("Follow-up not found.");
  if (fu.status !== "SCHEDULED") throw new ReviewError(`This follow-up is already ${fu.status.toLowerCase()}.`);
  if (!fu.subject || !fu.body) throw new ReviewError("This follow-up hasn't been drafted yet.");
  return fu;
}

export async function approveFollowUp(id: string, userId: string) {
  const fu = await loadPending(id);
  if (fu.reviewStatus !== "PENDING_REVIEW") throw new ReviewError("Only a follow-up awaiting review can be approved.");
  await assertCleanText(fu.subject!, fu.body!);
  const updated = await db.followUp.update({ where: { id }, data: { reviewStatus: "APPROVED", approvedById: userId, approvedAt: new Date() } });
  await audit({ actor: "USER", userId, action: "followup.approve", entityType: "FollowUp", entityId: id, detail: { campaignId: fu.campaignId, subject: fu.subject } });
  await logActivity({ companyId: fu.outreach.companyId, leadId: fu.outreach.leadId, type: "NOTE", message: `Follow-up (step ${fu.sequenceStep}) approved for ${fu.outreach.company.name}; it will send when it is due.` });
  return updated;
}

/** Saves an edit. The approval, if any, is withdrawn: the person must approve the new wording. */
export async function editFollowUp(id: string, input: { subject: string; body: string }, userId: string) {
  const fu = await loadPending(id);
  if (!input.subject.trim() || !input.body.trim()) throw new ReviewError("A follow-up needs a subject and a body.");
  await assertCleanText(input.subject, input.body);
  const updated = await db.followUp.update({
    where: { id },
    data: { subject: input.subject.trim(), body: input.body.trim(), reviewStatus: "PENDING_REVIEW", approvedById: null, approvedAt: null },
  });
  await audit({ actor: "USER", userId, action: "followup.edit", entityType: "FollowUp", entityId: id, detail: { campaignId: fu.campaignId } });
  return updated;
}

export async function rejectFollowUp(id: string, userId: string, reason: string) {
  const fu = await loadPending(id);
  const why = reason.trim() || "Rejected in review.";
  const updated = await db.followUp.update({
    where: { id },
    data: { reviewStatus: "REJECTED", status: "STOPPED", stoppedReason: `Rejected in review: ${why}`, approvedById: null, approvedAt: null },
  });
  await audit({ actor: "USER", userId, action: "followup.reject", entityType: "FollowUp", entityId: id, detail: { campaignId: fu.campaignId, reason: why } });
  return updated;
}

/**
 * Puts a follow-up that failed back in the queue to be tried again. Its approval (if any) is kept: the text
 * hasn't changed, only the delivery failed. The gate and the stop rules are checked again when it is sent.
 */
export async function retryFollowUp(id: string, userId: string) {
  const fu = await db.followUp.findUnique({ where: { id }, include: { outreach: { include: { company: true } } } });
  if (!fu) throw new ReviewError("Follow-up not found.");
  if (fu.status !== "FAILED") throw new ReviewError("Only a failed follow-up can be retried.");
  const updated = await db.followUp.update({
    where: { id },
    data: { status: "SCHEDULED", attempts: 0, lastError: null, stoppedReason: null, claimedAt: null, scheduledFor: new Date() },
  });
  await audit({ actor: "USER", userId, action: "followup.retry", entityType: "FollowUp", entityId: id, detail: { campaignId: fu.campaignId } });
  await logActivity({ companyId: fu.outreach.companyId, leadId: fu.outreach.leadId, type: "NOTE", message: `Follow-up (step ${fu.sequenceStep}) for ${fu.outreach.company.name} was put back in the queue to retry.` });
  return updated;
}
