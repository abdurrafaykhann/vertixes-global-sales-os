import { db } from "@/server/db";
import type { BackgroundJobKind, Prisma } from "@prisma/client";
import { advanceResearchPipeline, createResearchRun } from "./research";
import { qualifyLead } from "./lead-qualification";
import { generateOutreachDraft, OutreachQualityError, OutreachQcRejectedError } from "./outreach";
import { logActivity } from "./activity";
import { enrichLead } from "./enrichment/enrich-lead";

/**
 * The bulk-job engine: ONE unit of work per call ("tick"). A durable workflow
 * (src/workflows/bulk-job.ts) calls it in a loop; this file knows nothing about how it is
 * driven. That separation is what makes it testable against a real database with a fake
 * stage processor (see background-job-tick.int.test.ts).
 *
 * Concurrency model — a LEASE, not just optimistic locking. A tick claims the job with
 * `leaseUntil = now + TICK_LEASE_MS`; any other tick that arrives while the lease is live gets
 * "busy" and does no work. The lease expires by itself if the worker dies mid-stage, so a
 * killed tick is resumed (the next stage is re-derived from the lead's persisted state, never
 * from anything remembered in memory). The lease timestamp doubles as an ownership token: the
 * final write only applies if it still matches, so a tick that lost its lease can never
 * overwrite the tick that replaced it.
 */

/** Longer than the maximum function duration (300s on Hobby), so a live tick never loses its lease. */
export const TICK_LEASE_MS = 6 * 60 * 1000;

// See advanceResearch: a research run quiet for this long is treated as dead so the retry cap can count it.
const ABANDONED_RESEARCH_MS = 15 * 60 * 1000;
const MAX_RESEARCH_ATTEMPTS_PER_LEAD = 3;
// Attempts older than this don't count toward the retry cap (an earlier, unrelated session).
const RECENT_ATTEMPT_WINDOW_MS = 15 * 60 * 1000;

export interface JobResultEntry {
  leadId: string;
  companyName: string;
  ok: boolean;
  error: string | null;
}

export interface StageResult {
  /** false = this lead needs another tick (one more stage); true = final outcome in `entry`. */
  leadDone: boolean;
  entry?: JobResultEntry;
}

/**
 * continue  more work remains — call again immediately
 * busy      another worker holds the lease — wait a moment and call again
 * finished  the job is COMPLETED/FAILED (or was cancelled) — stop
 */
export type TickOutcome = "continue" | "busy" | "finished";

export interface TickDeps {
  processOneStage: (kind: BackgroundJobKind, leadId: string) => Promise<StageResult>;
}

function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Research is a multi-stage pipeline (research.ts). Each tick advances it by ONE stage, driving
 * it directly — there is no separate chain to nudge any more.
 */
async function advanceResearch(leadId: string, companyName: string): Promise<StageResult> {
  const allAttempts = await db.workflowRun.findMany({
    where: { leadId, workflowType: "COMPANY_RESEARCH" },
    orderBy: { createdAt: "desc" },
  });
  const latest = allAttempts[0];
  const recentAttempts = allAttempts.filter((a) => Date.now() - a.createdAt.getTime() < RECENT_ATTEMPT_WINDOW_MS);

  if (!latest || latest.status === "FAILED") {
    if (recentAttempts.length >= MAX_RESEARCH_ATTEMPTS_PER_LEAD) {
      return {
        leadDone: true,
        entry: {
          leadId,
          companyName,
          ok: false,
          error: `Research did not complete after ${recentAttempts.length} attempts. Try running Research on this company individually from the Leads page.`,
        },
      };
    }
    try {
      const run = await createResearchRun(leadId, "bulk job");
      await advanceResearchPipeline(run.id);
    } catch (err) {
      return { leadDone: true, entry: { leadId, companyName, ok: false, error: `Could not start research: ${errMsg(err)}` } };
    }
    return { leadDone: false };
  }

  if (latest.status === "COMPLETED") {
    return { leadDone: true, entry: { leadId, companyName, ok: true, error: null } };
  }

  // QUEUED or RUNNING: drive it one stage. A run with no progress for a very long time is dead.
  if (Date.now() - latest.updatedAt.getTime() > ABANDONED_RESEARCH_MS) {
    await db.workflowRun.update({
      where: { id: latest.id },
      data: { status: "FAILED", errorMessage: "Abandoned — no progress for over 15 minutes.", finishedAt: new Date(), leaseUntil: null },
    });
    return { leadDone: false };
  }
  await advanceResearchPipeline(latest.id);
  return { leadDone: false };
}

/**
 * Does exactly ONE unit of work, then returns. For QUALIFY/RESEARCH jobs that is one qualification or
 * one research stage. For AUTO_PIPELINE a lead needs several stages (qualify, research stages, draft
 * outreach); the next one is re-derived from the lead's persisted state (leadScore, researchStatus,
 * whether an Outreach row exists), so a killed tick resumes at the right stage.
 */
export async function processOneStage(kind: BackgroundJobKind, leadId: string): Promise<StageResult> {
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

  if (kind === "RESEARCH") return advanceResearch(leadId, companyName);

  if (kind === "ENRICH") {
    // Enrichment is a single unit of work. "No website" / "unreachable" are reported as failures so the
    // job result is honest about which leads could not be enriched and why; "nothing new" is a success.
    try {
      const r = await enrichLead(leadId);
      const ok = r.status === "enriched" || r.status === "nothing_new";
      return { leadDone: true, entry: { leadId, companyName, ok, error: ok ? null : r.message } };
    } catch (err) {
      return { leadDone: true, entry: { leadId, companyName, ok: false, error: errMsg(err) } };
    }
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
    // A research FAILURE ends this lead's pipeline. A research SUCCESS does not (outreach drafting is
    // next) — the next tick sees researchStatus DONE and moves on.
    if (result.leadDone && result.entry && !result.entry.ok) return result;
    return { leadDone: false };
  }

  const opportunity = await db.opportunity.findFirst({ where: { leadId }, orderBy: { createdAt: "desc" } });
  if (!opportunity) {
    return { leadDone: true, entry: { leadId, companyName, ok: false, error: "Research completed but no opportunity was scored — nothing to draft outreach for." } };
  }

  const existingOutreach = await db.outreach.findUnique({ where: { opportunityId: opportunity.id } });
  if (existingOutreach) return { leadDone: true, entry: { leadId, companyName, ok: true, error: null } };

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

const defaultDeps: TickDeps = { processOneStage };

const ACTIVE = ["QUEUED", "RUNNING"] as const;

/** After a lost write: is the job over (cancelled/finished by someone else) or just contended? */
async function outcomeAfterContention(jobId: string): Promise<TickOutcome> {
  const job = await db.backgroundJob.findUnique({ where: { id: jobId }, select: { status: true } });
  return !job || job.status === "COMPLETED" || job.status === "FAILED" ? "finished" : "busy";
}

/**
 * Processes exactly ONE stage of ONE lead under a lease. Safe to call concurrently and repeatedly:
 * a second caller gets "busy" while the first holds the lease, a cancelled job is "finished", and a
 * tick killed mid-stage resumes when its lease expires.
 */
export async function runBackgroundJobTick(jobId: string, deps: TickDeps = defaultDeps): Promise<TickOutcome> {
  const peek = await db.backgroundJob.findUnique({ where: { id: jobId }, select: { status: true } });
  if (!peek || peek.status === "COMPLETED" || peek.status === "FAILED") return "finished";

  // CLAIM FIRST, THEN DECIDE. What to work on is derived only from state read while holding the lease.
  // (Deciding from a read taken before the claim lets a slow worker redo a lead that a faster worker
  // finished and released in between — caught by the "many simultaneous workers" integration test.)
  const now = new Date();
  const lease = new Date(now.getTime() + TICK_LEASE_MS);
  const leaseFree: Prisma.BackgroundJobWhereInput = { OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }] };
  const claim = await db.backgroundJob.updateMany({
    where: { id: jobId, status: { in: [...ACTIVE] }, ...leaseFree },
    data: { status: "RUNNING", lastTickAt: now, leaseUntil: lease },
  });
  if (claim.count === 0) return outcomeAfterContention(jobId); // someone else owns it, or it was cancelled

  const owned = { id: jobId, status: "RUNNING" as const, leaseUntil: lease };

  // We are the only writer from here on, so this read is authoritative.
  const job = await db.backgroundJob.findUniqueOrThrow({ where: { id: jobId } });
  const leadIds = job.leadIds as string[];
  const existingResults = (job.results as JobResultEntry[] | null) ?? [];
  const doneLeadIds = new Set(existingResults.map((r) => r.leadId));
  // Keep working the lead already in progress (mid multi-stage) rather than picking a new one.
  const currentLeadId = job.currentLeadId && !doneLeadIds.has(job.currentLeadId) ? job.currentLeadId : undefined;
  const nextLeadId = currentLeadId ?? leadIds.find((id) => !doneLeadIds.has(id));

  if (!nextLeadId) {
    // Every lead is done: finalize.
    const fin = await db.backgroundJob.updateMany({
      where: owned,
      data: { status: "COMPLETED", completedAt: new Date(), leaseUntil: null },
    });
    if (fin.count === 0) return outcomeAfterContention(jobId);
    await logActivity({
      type: job.kind === "AUTO_PIPELINE" ? "AUTO_PIPELINE_STARTED" : "NOTE",
      message: `Background job (${job.kind.toLowerCase()}) finished — ${job.succeededCount} of ${job.totalCount} lead(s) succeeded.`,
    });
    return "finished";
  }

  const marked = await db.backgroundJob.updateMany({
    where: owned,
    data: { currentLeadId: nextLeadId, startedAt: job.startedAt ?? now },
  });
  if (marked.count === 0) return outcomeAfterContention(jobId); // cancelled between claim and here

  const startedMs = Date.now();

  let stage: StageResult;
  try {
    stage = await deps.processOneStage(job.kind, nextLeadId);
  } catch (err) {
    // Unexpected failure: free the lease so the retry (workflow step retry / next tick) can proceed
    // immediately instead of waiting for expiry. Re-derived state means no work is repeated needlessly.
    await db.backgroundJob.updateMany({ where: owned, data: { leaseUntil: null } });
    throw err;
  }

  if (!stage.leadDone) {
    // One stage of a multi-stage lead finished; more remain. Release the lease for the next tick.
    const released = await db.backgroundJob.updateMany({ where: owned, data: { leaseUntil: null, lastTickAt: new Date() } });
    if (released.count === 0) return outcomeAfterContention(jobId); // cancelled or lease lost mid-stage
    return "continue";
  }

  const entry = stage.entry!;
  const results = [...existingResults, entry];
  const processedCount = results.length;
  const succeededCount = results.filter((r) => r.ok).length;
  const failedCount = processedCount - succeededCount;
  // For a multi-stage lead this reflects only the final stage's tick; the ETA it feeds is a rough
  // estimate and never gates correctness.
  const elapsedMs = Date.now() - startedMs;
  const avgMsPerLead = job.avgMsPerLead
    ? Math.round((job.avgMsPerLead * (processedCount - 1) + elapsedMs) / processedCount)
    : elapsedMs;
  const nowDone = leadIds.length - processedCount <= 0;

  const written = await db.backgroundJob.updateMany({
    where: owned,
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
      leaseUntil: null,
    },
  });
  // Cancelled (or lease lost) while processing: do NOT overwrite whoever now owns the job.
  if (written.count === 0) return outcomeAfterContention(jobId);

  if (nowDone) {
    await logActivity({
      type: job.kind === "AUTO_PIPELINE" ? "AUTO_PIPELINE_STARTED" : "NOTE",
      message: `Background job (${job.kind.toLowerCase()}) finished — ${succeededCount} of ${leadIds.length} lead(s) succeeded.`,
    });
    return "finished";
  }
  return "continue";
}
