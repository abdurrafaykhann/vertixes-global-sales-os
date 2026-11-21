import type { Prisma } from "@prisma/client";
import { db } from "@/server/db";
import type { EmailProvider } from "@/server/providers/email-provider";
import { logActivity } from "../activity";
import { audit } from "../audit";
import { hasUnsubscribed } from "../conversations";
import { normalizeMessageId } from "../inbox/threading";
import { STOP_FOLLOWUP_STATUSES } from "../outreach";
import { evaluateGate, sendViaGate, SendBlockedError, type BlockCode } from "../send-gate";
import { classifySendError, decideRetry } from "./retry-policy";

/**
 * Everything about actually delivering ONE scheduled follow-up, shared by campaign follow-ups and the
 * global Day 3/7/14 sequence so both obey identical rules: stop rules, the SendGate (kill switch, window,
 * cap, suppression, approval), a claim so overlapping runs send once, and a retry policy for failures.
 * Callers decide WHAT to send and WHO approved it; this decides whether and how it goes out.
 */

export const FOLLOW_UP_INCLUDE = {
  outreach: {
    include: {
      lead: true,
      company: true,
      contact: true,
      conversation: { include: { messages: { where: { direction: "INBOUND" as const }, select: { id: true }, take: 1 } } },
    },
  },
} satisfies Prisma.FollowUpInclude;

export type DueFollowUp = Prisma.FollowUpGetPayload<{ include: typeof FOLLOW_UP_INCLUDE }>;

/** A claim older than this is assumed to belong to a worker that died mid-send. */
export const CLAIM_STALE_MS = 10 * 60 * 1000;

export interface DeliveryDeps {
  now: () => Date;
  pickProvider: () => Promise<{ provider: EmailProvider; accountId: string | null }>;
  recordSend: (accountId: string | null) => Promise<void>;
}

export interface DeliveryCounters {
  followUpsSent: number;
  waiting: number;
  stopped: number;
  failed: number;
  retried: number;
}

/** Reasons that apply to the whole run right now: stop trying the rest of it. */
export const RUN_LEVEL_BLOCKS: BlockCode[] = ["OUTSIDE_SEND_WINDOW", "CAMPAIGN_CAP_REACHED", "KILL_SWITCH", "CAMPAIGN_NOT_ACTIVE", "COMPLIANCE_NOT_CONFIGURED"];
/** Reasons about this one recipient that will never clear: stop the follow-up for good. */
export const PERMANENT_BLOCKS: BlockCode[] = ["SUPPRESSED", "COMPANY_UNSUBSCRIBED", "INVALID_RECIPIENT"];

/**
 * Anything that means "this person should not get another email from us". Checked before every send, so
 * a reply, bounce, unsubscribe or booked meeting that arrived after scheduling still stops it.
 */
export async function stopReason(fu: DueFollowUp): Promise<string | null> {
  const o = fu.outreach;
  if (o.status !== "SENT") return "The first email was never sent.";
  if (o.bouncedAt) return "The first email bounced, so this address can't receive mail.";
  if (STOP_FOLLOWUP_STATUSES.has(o.lead.status)) return "The lead has moved on (replied, meeting booked or closed).";
  if ((o.conversation?.messages.length ?? 0) > 0) return "They replied, so no further automatic follow-ups.";
  if (await hasUnsubscribed(o.companyId)) return "Contact unsubscribed, so they are never re-contacted.";
  const meeting = await db.meeting.findFirst({ where: { leadId: o.leadId, status: { in: ["SCHEDULED", "COMPLETED"] } }, select: { id: true } });
  if (meeting) return "A meeting is booked, so no more automatic follow-ups.";
  return null;
}

export async function stopFollowUp(id: string, reason: string, counters: DeliveryCounters): Promise<void> {
  await db.followUp.update({ where: { id }, data: { status: "STOPPED", stoppedReason: reason, claimedAt: null } });
  counters.stopped++;
}

export type DeliveryOutcome = "sent" | "stopped" | "waiting" | "waiting-all" | "failed" | "retrying" | "skipped";

export interface DeliverArgs {
  fu: DueFollowUp;
  subject: string;
  body: string;
  /** The person whose approval covers this exact text. The gate refuses without one. */
  approver: string;
  campaignId: string | null;
  mode: string;
  deps: DeliveryDeps;
  counters: DeliveryCounters;
}

export async function deliverFollowUp(a: DeliverArgs): Promise<DeliveryOutcome> {
  const { fu, deps, counters } = a;
  const o = fu.outreach;
  const now = deps.now();
  if (!o.contact?.email) {
    await stopFollowUp(fu.id, "No contact email on file.", counters);
    return "stopped";
  }
  const to = o.contact.email;

  const req = {
    kind: "FOLLOWUP" as const,
    to,
    companyId: o.companyId,
    approvedByUserId: a.approver,
    campaignId: a.campaignId,
    // Mail outside a campaign still respects the default sending window.
    defaultWindow: a.campaignId === null,
    now,
  };
  const decision = await evaluateGate(req);
  if (!decision.allowed) {
    if (PERMANENT_BLOCKS.includes(decision.code)) {
      await stopFollowUp(fu.id, decision.reason, counters);
      return "stopped";
    }
    counters.waiting++;
    return RUN_LEVEL_BLOCKS.includes(decision.code) ? "waiting-all" : "waiting";
  }

  // Claim it so an overlapping run can't send the same message.
  const claimed = await db.followUp.updateMany({
    where: { id: fu.id, status: "SCHEDULED", OR: [{ claimedAt: null }, { claimedAt: { lt: new Date(now.getTime() - CLAIM_STALE_MS) } }] },
    data: { claimedAt: now },
  });
  if (claimed.count === 0) return "skipped";

  try {
    const { provider, accountId } = await deps.pickProvider();
    if (!provider.isConfigured()) {
      const err = new Error("No email provider is configured.");
      err.name = "EmailProviderNotConfiguredError";
      throw err;
    }
    const result = await sendViaGate({ ...req, provider, message: { to, subject: a.subject, body: a.body } });
    await db.followUp.update({
      where: { id: fu.id },
      data: { status: "SENT", subject: a.subject, body: a.body, sentAt: deps.now(), claimedAt: null, sentMessageId: normalizeMessageId(result.messageId), lastError: null },
    });
    await deps.recordSend(accountId);
    await logActivity({ companyId: o.companyId, leadId: o.leadId, type: "FOLLOWUP_SENT", message: `Follow-up (step ${fu.sequenceStep}) sent to ${to} for ${o.company.name}.` });
    await audit({
      actor: "USER",
      userId: a.approver,
      action: a.campaignId ? "outreach_campaign.followup_send" : "followup.send",
      entityType: "FollowUp",
      entityId: fu.id,
      detail: { campaignId: a.campaignId, step: fu.sequenceStep, mode: a.mode, to, emailAccountId: accountId },
    });
    counters.followUpsSent++;
    return "sent";
  } catch (err) {
    // The decision can still change between the pre-check and the send (the gate re-checks inside sendViaGate).
    if (err instanceof SendBlockedError) {
      await db.followUp.update({ where: { id: fu.id }, data: { claimedAt: null } });
      if (PERMANENT_BLOCKS.includes(err.code)) {
        await stopFollowUp(fu.id, err.message, counters);
        return "stopped";
      }
      counters.waiting++;
      return RUN_LEVEL_BLOCKS.includes(err.code) ? "waiting-all" : "waiting";
    }

    const message = err instanceof Error ? err.message : "Send failed.";
    const kind = classifySendError(err);
    if (kind === "unavailable") {
      // Nothing wrong with this message: no inbox configured/available. Wait, and don't burn an attempt.
      await db.followUp.update({ where: { id: fu.id }, data: { claimedAt: null, lastError: message } });
      counters.waiting++;
      return "waiting-all";
    }

    const attempts = fu.attempts + 1;
    const retry = kind === "transient" ? decideRetry(attempts, now) : ({ action: "fail" } as const);
    if (retry.action === "retry") {
      await db.followUp.update({ where: { id: fu.id }, data: { attempts, lastError: message, scheduledFor: retry.scheduledFor, claimedAt: null } });
      counters.retried++;
      return "retrying";
    }
    const reason = kind === "permanent" ? `The mail server refused it: ${message}` : `Failed after ${attempts} attempts: ${message}`;
    await db.followUp.update({ where: { id: fu.id }, data: { status: "FAILED", attempts, lastError: message, stoppedReason: reason, claimedAt: null } });
    await logActivity({ companyId: o.companyId, leadId: o.leadId, type: "FOLLOWUP_FAILED", message: `Follow-up (step ${fu.sequenceStep}) failed for ${o.company.name}: ${reason}` });
    counters.failed++;
    return "failed";
  }
}
