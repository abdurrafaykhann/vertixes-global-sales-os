import crypto from "node:crypto";
import { after } from "next/server";
import { db } from "@/server/db";
import type { BackgroundJobKind, Prisma } from "@prisma/client";
import { getAppBaseUrl } from "@/lib/app-url";
import { startResearch, nudgeResearchPipeline } from "./research";
import { qualifyLead } from "./lead-qualification";
import { generateOutreachDraft, OutreachQualityError, OutreachQcRejectedError } from "./outreach";
import { logActivity } from "./activity";

/**
 * Why this exists: a bulk action over many leads (e.g. "qualify and
 * research all 99 leads") cannot run inside one HTTP request on
 * serverless — Vercel kills a function invocation after its
 * maxDuration, and even one lead's research chain can take a while, let
 * alone dozens sequentially. A BackgroundJob is processed one lead per
 * tick: each tick fully awaits that one lead's work, saves progress to
 * the DB, then fires the NEXT tick itself (a self-call, not something
 * the browser drives) before the invocation exits. That means the job
 * keeps advancing purely on the server, indefinitely, whether or not
 * any browser tab is open — closing the laptop does not stop it.
 */

// Confirmed live: the self-chain's own dispatch (triggerTick) does not
// reliably land every time on this platform — a stalled job has needed
// the self-heal below to recover, repeatedly, in production. AUTO_
// PIPELINE now processes one STAGE per tick rather than a whole
// 3-stage lead, but the outreach-draft stage alone still chains 3 AI
// calls (strategist, variants, QC) and can legitimately run 20-40s+ —
// confirmed 20s was too aggressive here and raced that stage, causing
// a redundant concurrent re-attempt on the same lead. 50s gives real
// margin below the 60s tick budget without being so long that a truly
// stalled job takes forever to recover.
const TICK_STALE_MS = 50_000;

// See the retry-cap comment further down where this is used.
const MAX_RESEARCH_ATTEMPTS_PER_LEAD = 3;

// A RUNNING research attempt this stale has very likely lost its own
// self-chain (research.ts's triggerResearchContinue can fail to land,
// same as this file's own triggerTick) — nudge it directly rather than
// waiting indefinitely. Past ABANDONED, treat it as dead: confirmed
// live, WorkflowRun rows from testing before self-chaining existed sat
// RUNNING forever with no path to ever reaching a terminal status,
// which silently defeated the retry cap below (it only counts a
// FAILED latest attempt, so an eternally-RUNNING one blocked the whole
// lead forever instead of ever being retried or given up on).
const STALE_RESEARCH_MS = 3 * 60 * 1000;
const ABANDONED_RESEARCH_MS = 15 * 60 * 1000;

// Attempts older than this don't count toward the retry cap — see the
// comment on advanceResearch's recentAttempts filter.
const RECENT_ATTEMPT_WINDOW_MS = 15 * 60 * 1000;

interface JobResultEntry {
  leadId: string;
  companyName: string;
  ok: boolean;
  error: string | null;
}

function signJob(jobId: string): string {
  const secret = process.env.AUTH_SECRET ?? "dev-fallback-secret";
  return crypto.createHmac("sha256", secret).update(jobId).digest("hex");
}

export function verifyJobToken(jobId: string, token: string | null): boolean {
  if (!token) return false;
  const expected = signJob(jobId);
  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Fires the next tick without making this invocation wait for it to
 * finish — we only wait long enough (8s, aborted) to be sure the
 * request was actually dispatched and accepted before this invocation
 * is allowed to exit; a too-short window here risks the dispatch never
 * really landing (observed with a cold route in local dev — see
 * background-jobs.ts's own tests). The triggered tick is a fully
 * independent invocation on Vercel's infra from that point on; if this
 * dispatch genuinely fails anyway, getBackgroundJob's stale-job check
 * re-triggers it the next time anyone polls status.
 */
function triggerTick(jobId: string) {
  after(async () => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      await fetch(`${getAppBaseUrl()}/api/jobs/${jobId}/tick`, {
        method: "POST",
        headers: { "x-job-token": signJob(jobId) },
        signal: controller.signal,
      });
    } catch {
      // Aborting our own wait after dispatch is expected, not an error.
    } finally {
      clearTimeout(timeout);
    }
  });
}

export async function createBackgroundJob(
  kind: BackgroundJobKind,
  leadIds: string[],
  createdById?: string,
) {
  const job = await db.backgroundJob.create({
    data: {
      kind,
      leadIds: leadIds as unknown as Prisma.InputJsonValue,
      totalCount: leadIds.length,
      createdById,
    },
  });

  triggerTick(job.id);
  return job;
}

function estimateEtaSeconds(job: {
  status: string;
  totalCount: number;
  processedCount: number;
  avgMsPerLead: number | null;
}): number | null {
  if (job.status === "COMPLETED" || job.status === "FAILED") return 0;
  if (!job.avgMsPerLead) return null;
  const remaining = job.totalCount - job.processedCount;
  return Math.round((remaining * job.avgMsPerLead) / 1000);
}

/**
 * If a job looks RUNNING but hasn't ticked in a while, the self-chain
 * dispatch from the previous tick (or even the very first one, from
 * createBackgroundJob) likely failed silently (transient network
 * error, cold-start hiccup) — confirmed live, more than once. Re-
 * triggering it here means simply checking status, from anywhere, any
 * time, nudges a stalled job back to life instead of requiring the
 * original browser session. Must run for every RUNNING job any status
 * check touches — including the Jobs page's LIST view, not just a
 * single job's own page, or a job that stalls before anyone opens its
 * individual page (e.g. it never got a first tick at all) sits there
 * forever since nothing else calls this.
 */
function selfHealIfStale(job: { id: string; status: string; lastTickAt: Date | null }) {
  const stale =
    job.status === "RUNNING" &&
    (!job.lastTickAt || Date.now() - job.lastTickAt.getTime() > TICK_STALE_MS);
  if (stale) triggerTick(job.id);
}

export async function getBackgroundJob(id: string) {
  const job = await db.backgroundJob.findUnique({ where: { id } });
  if (!job) return null;

  selfHealIfStale(job);

  return { ...job, etaSeconds: estimateEtaSeconds(job) };
}

export async function listBackgroundJobs(limit = 20) {
  const jobs = await db.backgroundJob.findMany({
    orderBy: { createdAt: "desc" },
    take: limit,
  });
  for (const job of jobs) selfHealIfStale(job);
  return jobs.map((job) => ({ ...job, etaSeconds: estimateEtaSeconds(job) }));
}

/**
 * Stops a job in place — e.g. an accidental duplicate run competing
 * for the same free-tier AI rate limits as another job. Reuses FAILED
 * rather than adding a CANCELLED status: the tick guard already
 * no-ops on any status other than QUEUED/RUNNING, so this is enough to
 * stop the self-chain, and every lead already processed keeps its
 * result — only the leads not yet reached are left undone.
 */
export async function cancelBackgroundJob(id: string) {
  const job = await db.backgroundJob.findUnique({ where: { id } });
  if (!job || job.status === "COMPLETED" || job.status === "FAILED") return job;

  return db.backgroundJob.update({
    where: { id },
    data: { status: "FAILED", errorMessage: "Cancelled by user.", completedAt: new Date() },
  });
}

function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Research is itself now a multi-stage, self-chaining pipeline (see
 * research.ts) that keeps advancing on its own regardless of who
 * called it — so this must NOT block-wait for it the way it used to.
 * A tick that awaited runResearchAndAwaitCompletion could exceed the
 * tick route's own 60s budget and get killed, even though research
 * itself was still progressing fine independently; the killed tick
 * looked like a failure and triggered pointless duplicate retries.
 * Instead: kick research off (or start another attempt if the latest
 * one failed and the retry cap isn't hit) and return immediately,
 * checking again on a later tick — the standard non-blocking,
 * re-derive-from-DB-state pattern used everywhere else in this file.
 */
async function advanceResearch(leadId: string, companyName: string): Promise<StageResult> {
  const allAttempts = await db.workflowRun.findMany({
    where: { leadId, workflowType: "COMPANY_RESEARCH" },
    orderBy: { createdAt: "desc" },
  });
  const latest = allAttempts[0];
  // The retry cap only makes sense for repeated failures within ONE
  // real run — an attempt from hours ago (an earlier, unrelated
  // session, or testing) shouldn't count against a fresh run today.
  // Confirmed live: without this window, leads with old test history
  // hit the cap immediately, before the current code ever got a shot.
  const recentAttempts = allAttempts.filter((a) => Date.now() - a.createdAt.getTime() < RECENT_ATTEMPT_WINDOW_MS);

  if (!latest || latest.status === "FAILED") {
    if (recentAttempts.length >= MAX_RESEARCH_ATTEMPTS_PER_LEAD) {
      return {
        leadDone: true,
        entry: {
          leadId,
          companyName,
          ok: false,
          error: `Research did not complete after ${recentAttempts.length} attempts — it likely keeps exceeding the platform's time limit for this company. Try running Research on it individually from the Leads page, or upgrade the Vercel plan for a longer function duration.`,
        },
      };
    }
    try {
      await startResearch(leadId);
    } catch (err) {
      return { leadDone: true, entry: { leadId, companyName, ok: false, error: `Could not start research: ${errMsg(err)}` } };
    }
    return { leadDone: false };
  }

  if (latest.status === "COMPLETED") {
    return { leadDone: true, entry: { leadId, companyName, ok: true, error: null } };
  }

  // QUEUED or RUNNING. Normally its own self-chain is advancing it —
  // just check again next tick. But if it's gone quiet for a while,
  // that self-chain likely died; nudge it over HTTP (idempotent — a
  // no-op if it isn't actually stuck) rather than calling it in-process
  // — an in-process, unawaited call has no after()/waitUntil
  // protection and can be cut off before doing any real work, the same
  // deadlock class this module's own self-chain had before it shipped.
  // If it's been quiet for a very long time, treat it as abandoned so
  // the retry cap above can eventually count it and move on.
  const staleMs = Date.now() - latest.updatedAt.getTime();
  if (staleMs > ABANDONED_RESEARCH_MS) {
    await db.workflowRun.update({
      where: { id: latest.id },
      data: { status: "FAILED", errorMessage: "Abandoned — no progress for over 15 minutes.", finishedAt: new Date() },
    });
  } else if (staleMs > STALE_RESEARCH_MS) {
    await nudgeResearchPipeline(latest.id);
  }
  return { leadDone: false };
}

interface StageResult {
  /** false = this lead needs another tick (one more stage); true = final outcome below. */
  leadDone: boolean;
  entry?: JobResultEntry;
}

/**
 * Does exactly ONE unit of work, then returns. For QUALIFY/RESEARCH
 * jobs that's the whole (single-AI-call-ish) lead. For AUTO_PIPELINE,
 * a lead needs 3 stages (qualify, research, draft outreach) and a full
 * chain can exceed even a generous tick budget — confirmed live: a
 * tick got hard-killed by the platform mid-chain, wasting the AI calls
 * already made and leaving the job stuck. So AUTO_PIPELINE does ONE
 * STAGE per tick instead, re-deriving which stage is next from the
 * lead's actual persisted state (leadScore, researchStatus, whether an
 * Outreach row exists) rather than from job bookkeeping — that makes a
 * killed-mid-flight tick naturally resume at the right stage next time
 * instead of restarting the whole lead from scratch.
 */
async function processOneStage(kind: BackgroundJobKind, leadId: string): Promise<StageResult> {
  const lead = await db.lead.findUnique({ where: { id: leadId }, include: { company: true } });
  if (!lead) return { leadDone: true, entry: { leadId, companyName: "(unknown)", ok: false, error: "Lead not found." } };
  const companyName = lead.company.name;

  if (kind === "QUALIFY") {
    try {
      await qualifyLead(leadId);
      return { leadDone: true, entry: { leadId, companyName, ok: true, error: null } };
    } catch (err) {
      return { leadDone: true, entry: { leadId, companyName, ok: false, error: errMsg(err) } };
    }
  }

  if (kind === "RESEARCH") {
    return advanceResearch(leadId, companyName);
  }

  // AUTO_PIPELINE, one stage at a time.
  if (lead.leadScore == null) {
    try {
      await qualifyLead(leadId);
    } catch (err) {
      return { leadDone: true, entry: { leadId, companyName, ok: false, error: `Qualify failed: ${errMsg(err)}` } };
    }
    return { leadDone: false };
  }

  if (lead.researchStatus !== "DONE") {
    const result = await advanceResearch(leadId, companyName);
    // Only propagate advanceResearch's "done" when it's a genuine
    // failure for THIS lead's whole AUTO_PIPELINE run — a successful
    // research completion is NOT the end of this lead's work (outreach
    // drafting is next), so that case falls through to "check again
    // next tick," and the next tick's researchStatus check above will
    // see DONE and move on to the outreach stage below.
    if (result.leadDone && result.entry && !result.entry.ok) return result;
    return { leadDone: false };
  }

  const opportunity = await db.opportunity.findFirst({ where: { leadId }, orderBy: { createdAt: "desc" } });
  if (!opportunity) {
    return { leadDone: true, entry: { leadId, companyName, ok: false, error: "Research completed but no opportunity was scored — nothing to draft outreach for." } };
  }

  const existingOutreach = await db.outreach.findUnique({ where: { opportunityId: opportunity.id } });
  if (existingOutreach) {
    return { leadDone: true, entry: { leadId, companyName, ok: true, error: null } };
  }

  try {
    await generateOutreachDraft(opportunity.id);
    return { leadDone: true, entry: { leadId, companyName, ok: true, error: null } };
  } catch (err) {
    const message =
      err instanceof OutreachQualityError || err instanceof OutreachQcRejectedError
        ? `Outreach draft failed quality control: ${err.message}`
        : `Outreach draft failed: ${errMsg(err)}`;
    return { leadDone: true, entry: { leadId, companyName, ok: false, error: message } };
  }
}

/**
 * Processes exactly ONE stage of ONE lead, then either fires the next
 * tick or marks the job COMPLETED. Idempotent against duplicate/racing
 * ticks (e.g. the self-heal in getBackgroundJob firing alongside a tick
 * that was just slow, not actually dead): a job already COMPLETED/
 * FAILED, or with no leads left to claim, is a no-op. Also idempotent
 * against a tick that got hard-killed mid-stage — processOneStage
 * re-derives the next stage from the lead's real persisted state, not
 * from anything this function remembers, so a retry resumes correctly
 * instead of redoing already-finished work.
 *
 * Every write here is optimistically locked against the job's
 * updatedAt read at the top of this function (or re-read after the
 * claim step) — confirmed live: two ticks (the normal self-chain and a
 * self-heal, both legitimate) can genuinely run concurrently, and a
 * plain read-then-write of the results array let the later one
 * silently clobber the earlier one's completed lead, losing its
 * result entirely without processedCount ever reflecting it. An
 * updateMany that also matches on updatedAt affects 0 rows if another
 * tick wrote in between, which this treats as "someone else is already
 * handling this" and backs off rather than overwriting.
 */
export async function runBackgroundJobTick(jobId: string): Promise<void> {
  const job = await db.backgroundJob.findUnique({ where: { id: jobId } });
  if (!job || job.status === "COMPLETED" || job.status === "FAILED") return;

  const leadIds = job.leadIds as string[];
  const existingResults = (job.results as JobResultEntry[] | null) ?? [];
  const doneLeadIds = new Set(existingResults.map((r) => r.leadId));
  // Keep working the lead already in progress (mid multi-stage
  // AUTO_PIPELINE) rather than picking a new one each tick.
  const currentLeadId =
    job.currentLeadId && !doneLeadIds.has(job.currentLeadId) ? job.currentLeadId : undefined;
  const nextLeadId = currentLeadId ?? leadIds.find((id) => !doneLeadIds.has(id));

  if (!nextLeadId) {
    // Nothing left — another tick (or this one, racing) already
    // finished every lead. The guard above already ruled out
    // COMPLETED/FAILED, so this job genuinely still needs finalizing.
    const claim = await db.backgroundJob.updateMany({
      where: { id: jobId, updatedAt: job.updatedAt },
      data: { status: "COMPLETED", completedAt: new Date() },
    });
    if (claim.count === 0) return; // another tick already changed this job — let it own the finalize
    await logActivity({
      type: job.kind === "AUTO_PIPELINE" ? "AUTO_PIPELINE_STARTED" : "NOTE",
      message: `Background job (${job.kind.toLowerCase()}) finished — ${job.succeededCount} of ${job.totalCount} lead(s) succeeded.`,
    });
    return;
  }

  const claim = await db.backgroundJob.updateMany({
    where: { id: jobId, updatedAt: job.updatedAt },
    data: {
      status: "RUNNING",
      startedAt: job.startedAt ?? new Date(),
      currentLeadId: nextLeadId,
      lastTickAt: new Date(),
    },
  });
  if (claim.count === 0) {
    // Another tick raced us and already claimed/modified this job
    // since we read it — back off instead of duplicating its work.
    return;
  }

  // Re-read to pick up the fresh updatedAt our own claim above just
  // set, so the FINAL write below is optimistically locked against
  // THAT, not the (now stale) value from the top of this function.
  const claimedJob = await db.backgroundJob.findUnique({ where: { id: jobId } });
  if (!claimedJob) return;

  const stage = await processOneStage(job.kind, nextLeadId);

  if (!stage.leadDone) {
    // One stage of a multi-stage lead finished — more remain. Don't
    // touch processedCount/results (this lead isn't done), just keep
    // the chain moving so the next stage runs as its own bounded tick.
    triggerTick(jobId);
    return;
  }

  const entry = stage.entry!;
  const results = [...existingResults, entry];
  const processedCount = results.length;
  const succeededCount = results.filter((r) => r.ok).length;
  const failedCount = processedCount - succeededCount;
  // Note: for a multi-stage AUTO_PIPELINE lead this only reflects the
  // FINAL stage's tick — earlier stages ran as separate ticks whose
  // time isn't attributed here. The ETA this feeds is a rough estimate
  // for that job kind, not exact; it's never used to gate correctness.
  const elapsedMs = claimedJob.lastTickAt ? Date.now() - claimedJob.lastTickAt.getTime() : 0;
  const avgMsPerLead = claimedJob.avgMsPerLead
    ? Math.round((claimedJob.avgMsPerLead * (processedCount - 1) + elapsedMs) / processedCount)
    : elapsedMs;

  const remaining = leadIds.length - processedCount;
  const nowDone = remaining <= 0;

  const finalWrite = await db.backgroundJob.updateMany({
    where: { id: jobId, updatedAt: claimedJob.updatedAt },
    data: {
      status: nowDone ? "COMPLETED" : "RUNNING",
      processedCount,
      succeededCount,
      failedCount,
      avgMsPerLead,
      results: results as unknown as Prisma.InputJsonValue,
      currentLeadId: null,
      completedAt: nowDone ? new Date() : null,
      lastTickAt: new Date(),
    },
  });
  if (finalWrite.count === 0) {
    // Something else touched this job between our claim and now (e.g.
    // a cancel, or another concurrent tick) — don't blindly overwrite
    // it with our possibly-stale view. Just nudge the chain and let
    // the next tick reconcile from fresh state.
    triggerTick(jobId);
    return;
  }

  if (nowDone) {
    await logActivity({
      type: job.kind === "AUTO_PIPELINE" ? "AUTO_PIPELINE_STARTED" : "NOTE",
      message: `Background job (${job.kind.toLowerCase()}) finished — ${succeededCount} of ${leadIds.length} lead(s) succeeded.`,
    });
  } else {
    triggerTick(jobId);
  }
}
