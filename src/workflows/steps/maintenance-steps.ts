import { runHealthChecks } from "@/server/services/integrations/health";
import { checkInboxAndClassify } from "@/server/services/inbox/sync";
import { runLegacyFollowUpTick, type TickSummary as FollowUpSummary } from "@/server/services/outreach-campaigns/runner";
import { recoverStuckWork, type RecoverySummary } from "@/server/services/job-recovery";
import { startBulkJobRunner } from "@/server/services/background-jobs";
import { startResearchRunner } from "@/server/services/research-launch";
import { runCampaignTick, type TickSummary } from "@/server/services/outreach-campaigns/runner";

export type InboxPollResult =
  | { status: "ok"; processed: number; escalated: number; unmatched: number; total: number }
  | { status: "skipped"; reason: string };

/**
 * Polls every configured inbox and classifies replies. Mail is only READ (never flagged), and drafted
 * replies still need a person's approval. Not being configured is a normal state, not an error.
 */
export async function pollInboxStep(): Promise<InboxPollResult> {
  "use step";
  try {
    const r = await checkInboxAndClassify();
    return { status: "ok", ...r };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (/not configured/i.test(message) || /no .*inbox/i.test(message)) return { status: "skipped", reason: message };
    throw err; // a real failure: let the step retry
  }
}

/**
 * Moves the global Day 3/7/14 follow-ups along: drafts them ahead into the review queue and sends the ones a
 * person has approved, inside the sending window, through SendGate. Nothing unreviewed can go out. Always safe
 * to run.
 */
export async function followUpScanStep(): Promise<FollowUpSummary> {
  "use step";
  return runLegacyFollowUpTick();
}

/** Restarts drivers for background jobs and research runs that went quiet. */
export async function recoverStuckStep(): Promise<RecoverySummary> {
  "use step";
  return recoverStuckWork({ startJobRunner: startBulkJobRunner, startResearchRunner });
}

/**
 * Moves every active outreach campaign forward: drafts first emails and follow-ups into the review queue
 * and sends what is due, approved and allowed. Every send still passes SendGate, so the kill switch, a
 * paused campaign, the sending window and the daily cap all hold.
 */
export async function campaignTickStep(): Promise<TickSummary> {
  "use step";
  return runCampaignTick();
}

/**
 * Re-checks the database, mailboxes and n8n so the Integrations page and its failure counts stay current
 * without anyone pressing a button. Each probe is isolated; a failing check is recorded, not thrown.
 */
export async function healthCheckStep(): Promise<{ checked: number; unhealthy: number }> {
  "use step";
  const rows = await runHealthChecks();
  return { checked: rows.length, unhealthy: rows.filter((r) => r.status === "DEGRADED" || r.status === "DOWN").length };
}
