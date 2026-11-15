import { hmacHex, verifyHmacToken } from "@/server/security/secrets";
import { groundEvidence } from "./grounding";
import { db } from "@/server/db";
import * as cheerio from "cheerio";
import { getAIProvider } from "@/server/providers/get-ai-provider";
import { analyzeWebsite } from "@/server/providers/website-analyzer";
import {
  researchSummarySchema,
  problemDiscoverySchema,
} from "@/lib/validation/research";
import { logActivity } from "./activity";
import {
  createWorkflowRun,
  getWorkflowRun,
  updateWorkflowRun,
} from "./workflow-runs";
import { ensureSolutionMatches } from "./solution-matching";
import { ensureSalesIntelligence } from "./sales-intelligence";
import { computeOpportunity } from "./opportunity-engine";
import { computeWebsiteOpportunity } from "./website-opportunity";
import { triggerN8nWorkflow } from "./n8n-trigger";
import type { Prisma, WorkflowRun } from "@prisma/client";
import { after } from "next/server";
import { getAppBaseUrl } from "@/lib/app-url";

const MAX_PAGE_TEXT_CHARS = 6000;

// Confirmed live: the full research chain (website audit + business
// research + problem discovery + solution matching + sales intelligence
// + opportunity scoring — 4-5 sequential AI calls plus real network
// fetches) can exceed even a 60s serverless budget, getting hard-killed
// mid-flight before ever reaching a terminal status. Same self-chaining
// pattern as background-jobs.ts: the pipeline runs as two checkpointed
// stages instead of one atomic call, each its own bounded invocation
// that fires the next stage itself before it exits. Signing/dispatch
// logic is deliberately duplicated from background-jobs.ts rather than
// shared — that code is already proven live and this keeps changes to
// it at zero risk.
function signResearchContinue(jobId: string): string {
  return hmacHex(`research:${jobId}`); // throws if AUTH_SECRET is unset — no literal fallback (audit F-13)
}

export function verifyResearchContinueToken(jobId: string, token: string | null): boolean {
  return verifyHmacToken(`research:${jobId}`, token);
}

/**
 * Deliberately NOT wrapped in after() — unlike background-jobs.ts's
 * triggerTick. Reason: this can be reached from
 * runResearchAndAwaitCompletion, which synchronously polls the
 * WorkflowRun status in a loop within the SAME invocation right after
 * calling this. after() only fires once THIS invocation's response is
 * fully sent, but that can't happen until the poll loop resolves —
 * which needs this dispatch to have actually fired. Wrapping it in
 * after() here would deadlock: the poll loop would spin for its full
 * timeout while the continuation that would advance the job sits
 * queued behind it. A direct, immediately-dispatched fetch (still
 * bounded to an 8s wait before we stop waiting on it, same reasoning
 * as triggerTick) works correctly from every calling context.
 */
/**
 * Public entry point for nudging a research pipeline from OUTSIDE this
 * module (background-jobs.ts's AUTO_PIPELINE research stage) —
 * dispatches over HTTP rather than calling runResearchPipeline
 * in-process. Confirmed live: an in-process, un-awaited, fire-and-
 * forget call has no after()/waitUntil protection, so the platform can
 * freeze the caller's invocation before the nudge gets to do any real
 * work at all — the exact same class of bug as the deadlock this
 * module's own self-chain hit before it shipped. Callers should await
 * this (it's bounded to ~8s, same as the internal self-chain dispatch)
 * rather than leaving it unawaited.
 */
export async function nudgeResearchPipeline(jobId: string): Promise<void> {
  await triggerResearchContinue(jobId);
}

async function triggerResearchContinue(jobId: string) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    await fetch(`${getAppBaseUrl()}/api/research/${jobId}/continue`, {
      method: "POST",
      headers: { "x-research-token": signResearchContinue(jobId) },
      signal: controller.signal,
    });
  } catch {
    // Aborting our own wait after dispatch is expected, not an error.
  } finally {
    clearTimeout(timeout);
  }
}

function htmlToText(html: string): string {
  const $ = cheerio.load(html);
  $("script, style, noscript").remove();
  return $("body").text().replace(/\s+/g, " ").trim();
}

/**
 * Starts a research job for a lead's company and returns immediately —
 * the pipeline runs detached (fire-and-forget) so the API response
 * never blocks on a long process. This is the same shape n8n would
 * eventually call into: create the job row, do the work, update the
 * row. PostgreSQL stays the source of truth either way — see
 * docs/workflows.md.
 */
export async function startResearch(leadId: string) {
  const lead = await db.lead.findUnique({ where: { id: leadId }, include: { company: true } });
  if (!lead) throw new Error("Lead not found");

  const job = await createWorkflowRun({
    workflowType: "COMPANY_RESEARCH",
    companyId: lead.companyId,
    leadId: lead.id,
  });

  await db.lead.update({ where: { id: leadId }, data: { researchStatus: "PENDING" } });
  await logActivity({
    companyId: lead.companyId,
    leadId: lead.id,
    type: "RESEARCH_STARTED",
    message: `Research started for ${lead.company.name}.`,
  });

  after(async () => {
    try {
      await runOrTriggerResearch(job.id, lead.companyId, lead.company.website, lead.id);
    } catch (err) {
      console.error(`Research pipeline ${job.id} crashed:`, err);
    }
  });

  return job;
}

/**
 * Same as startResearch(), but awaits the pipeline to a terminal state
 * before returning — for a caller that's already running detached
 * (e.g. the CSV auto-pipeline orchestrator) and needs to know research
 * genuinely finished before starting the next stage (Outreach). Bounds
 * the wait at 5 minutes so a stuck job can't hang the caller forever;
 * covers both the in-process executor (already synchronous by the time
 * runOrTriggerResearch resolves) and an n8n-driven run (polls until the
 * n8n callback marks it COMPLETED/FAILED).
 */
export async function runResearchAndAwaitCompletion(
  leadId: string,
): Promise<{ jobId: string; status: string; errorMessage: string | null }> {
  const lead = await db.lead.findUnique({ where: { id: leadId }, include: { company: true } });
  if (!lead) throw new Error("Lead not found");

  const job = await createWorkflowRun({
    workflowType: "COMPANY_RESEARCH",
    companyId: lead.companyId,
    leadId: lead.id,
  });

  await db.lead.update({ where: { id: leadId }, data: { researchStatus: "PENDING" } });
  await logActivity({
    companyId: lead.companyId,
    leadId: lead.id,
    type: "RESEARCH_STARTED",
    message: `Research started for ${lead.company.name} (auto-pipeline).`,
  });

  try {
    await runOrTriggerResearch(job.id, lead.companyId, lead.company.website, lead.id);
  } catch (err) {
    console.error(`Research pipeline ${job.id} crashed:`, err);
  }

  const timeoutMs = 5 * 60 * 1000;
  const staleMs = 50_000; // margin below the continue route's 60s maxDuration — see background-jobs.ts's TICK_STALE_MS for the same reasoning
  const start = Date.now();
  let finalJob = await getWorkflowRun(job.id);
  let lastProgressAt = Date.now();
  let lastSeenUpdatedAt = finalJob?.updatedAt.getTime() ?? 0;

  while (finalJob && (finalJob.status === "QUEUED" || finalJob.status === "RUNNING") && Date.now() - start < timeoutMs) {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    finalJob = await getWorkflowRun(job.id);

    const updatedAt = finalJob?.updatedAt.getTime() ?? lastSeenUpdatedAt;
    if (updatedAt !== lastSeenUpdatedAt) {
      lastSeenUpdatedAt = updatedAt;
      lastProgressAt = Date.now();
    } else if (finalJob && Date.now() - lastProgressAt > staleMs) {
      // No progress in a while — the previous stage's continuation
      // dispatch likely failed silently (same transient issue seen
      // with background jobs). Nudge it directly rather than over
      // HTTP, since we're already inside a server context.
      lastProgressAt = Date.now();
      runResearchPipeline(job.id).catch((err) => console.error(`Research self-heal for ${job.id} failed:`, err));
    }
  }

  return { jobId: job.id, status: finalJob?.status ?? "FAILED", errorMessage: finalJob?.errorMessage ?? null };
}

/**
 * Tries n8n first (when configured and a "research" webhook is wired
 * up there) — same public interface either way, per docs/workflows.md
 * §n8n integration boundary. n8n then drives the job to completion by
 * calling POST /api/workflows/[id]/callback and writing the resulting
 * ResearchReport/Evidence/Problem rows directly to Postgres itself.
 * Falls back to the in-process pipeline otherwise, so Research keeps
 * working exactly as before whenever n8n isn't configured, or isn't
 * wired up for this particular step yet.
 */
async function runOrTriggerResearch(jobId: string, companyId: string, website: string | null, leadId: string | null) {
  try {
    const triggered = await triggerN8nWorkflow("research", jobId, { companyId, website, leadId });
    if (triggered) return;
  } catch (err) {
    console.error(`n8n research trigger failed for job ${jobId}, falling back to in-process:`, err);
  }
  await runResearchPipeline(jobId);
}

export async function retryResearch(jobId: string) {
  const previous = await getWorkflowRun(jobId);
  if (!previous) throw new Error("Job not found");

  const job = await createWorkflowRun({
    workflowType: "COMPANY_RESEARCH",
    companyId: previous.companyId,
    leadId: previous.leadId ?? undefined,
    retryCount: previous.retryCount + 1,
  });

  if (previous.leadId) {
    await db.lead.update({ where: { id: previous.leadId }, data: { researchStatus: "PENDING" } });
    await logActivity({
      companyId: previous.companyId,
      leadId: previous.leadId,
      type: "RESEARCH_STARTED",
      message: "Research retried.",
    });
  }

  after(async () => {
    try {
      const company = await db.company.findUnique({ where: { id: previous.companyId } });
      await runOrTriggerResearch(job.id, previous.companyId, company?.website ?? null, previous.leadId);
    } catch (err) {
      console.error(`Research pipeline ${job.id} crashed:`, err);
    }
  });

  return job;
}

async function markFailed(
  jobId: string,
  leadId: string | null,
  companyId: string,
  companyName: string,
  message: string,
) {
  await updateWorkflowRun(jobId, {
    status: "FAILED",
    errorMessage: message,
    finishedAt: new Date(),
  });
  if (leadId) {
    await db.lead.update({ where: { id: leadId }, data: { researchStatus: "FAILED" } });
  }
  await logActivity({
    companyId,
    leadId: leadId ?? undefined,
    type: "RESEARCH_FAILED",
    message: `Research failed for ${companyName}: ${message}`,
  });
}

/**
 * Stage dispatcher — figures out which of the 3 checkpointed stages
 * this job still needs (by what's already persisted, not by anything
 * remembered in memory) and runs exactly that one, then either
 * finishes/fails or self-triggers the next stage. Safe to call
 * repeatedly for the same jobId: a stage that already completed is
 * skipped, matching the same idempotent-resume pattern used for
 * AUTO_PIPELINE jobs in background-jobs.ts.
 */
export async function runResearchPipeline(jobId: string) {
  const job = await getWorkflowRun(jobId);
  if (!job || job.status === "COMPLETED" || job.status === "FAILED") return;

  const company = await db.company.findUnique({ where: { id: job.companyId } });
  if (!company) {
    await markFailed(jobId, job.leadId, job.companyId, "unknown company", "Company not found.");
    return;
  }

  const report = await db.researchReport.findFirst({ where: { workflowRunId: jobId } });

  if (!report) {
    const created = await runResearchStageA(jobId, job, company);
    if (!created) return; // stage A failed and already called markFailed
    await triggerResearchContinue(jobId);
    return;
  }

  // "Problems found" can't distinguish "discovery hasn't run yet" from
  // "discovery ran and genuinely found none" (a valid, expected
  // outcome) — the workflow's own recorded stage is unambiguous and
  // already tracked for the UI, so use that to resume correctly.
  // "Identifying problems" is set as stage B STARTS (so a kill mid-AI-
  // call still shows that as the current stage) — "Problems identified"
  // is the real completion checkpoint, one step later.
  const stageOrder = ["Evidence collected", "Identifying problems", "Problems identified", "Matching solutions", "Building sales intelligence", "Scoring opportunity", "Research complete"];
  const stageIndex = stageOrder.indexOf(job.currentStage ?? "");

  if (stageIndex < stageOrder.indexOf("Problems identified")) {
    const ok = await runResearchStageB(jobId, job, company, report);
    if (!ok) return; // stage B failed and already called markFailed
    await triggerResearchContinue(jobId);
    return;
  }

  await runResearchStageC(jobId, job, company, report);
}

async function runResearchStageA(
  jobId: string,
  job: WorkflowRun,
  company: { id: string; website: string | null; name: string; industry: string | null; location: string | null; description: string | null },
) {
  await updateWorkflowRun(jobId, {
    status: "RUNNING",
    currentStage: "Fetching website",
    progress: 10,
    startedAt: new Date(),
  });

  // --- Website audit (only if a website is on file) ---
  let websiteAuditId: string | null = null;
  const fetchedTexts: { url: string; text: string }[] = [];
  const combinedEvidence: {
    statement: string;
    sourceUrl: string | null;
    sourceType: "WEBSITE_PAGE" | "MANUAL";
    confidence: number;
  }[] = [];

  if (company.website) {
    const analysis = await analyzeWebsite(company.website);

    const audit = await db.websiteAudit.create({
      data: {
        companyId: company.id,
        overallScore: analysis.scores?.overallScore ?? null,
        designScore: analysis.scores?.designScore ?? null,
        uxScore: analysis.scores?.uxScore ?? null,
        mobileScore: analysis.scores?.mobileScore ?? null,
        performanceScore: analysis.scores?.performanceScore ?? null,
        conversionScore: analysis.scores?.conversionScore ?? null,
        contentScore: analysis.scores?.contentScore ?? null,
        trustScore: analysis.scores?.trustScore ?? null,
        technicalScore: analysis.scores?.technicalScore ?? null,
        topProblems: analysis.topProblems as Prisma.InputJsonValue,
        recommendedImprovements: analysis.recommendedImprovements as Prisma.InputJsonValue,
        reasoning: analysis.reasoning,
        methodologyNote: analysis.methodologyNote,
      },
    });
    websiteAuditId = audit.id;

    if (job.leadId && audit.overallScore != null) {
      await db.lead.update({ where: { id: job.leadId }, data: { websiteScore: audit.overallScore } });
    }

    if (analysis.homepage.ok && analysis.homepage.html) {
      const text = htmlToText(analysis.homepage.html).slice(0, MAX_PAGE_TEXT_CHARS);
      fetchedTexts.push({ url: analysis.homepage.url, text });
    }
    for (const page of analysis.additionalPages) {
      if (page.ok && page.html) {
        fetchedTexts.push({ url: page.url, text: htmlToText(page.html).slice(0, MAX_PAGE_TEXT_CHARS) });
      }
    }

    if (analysis.signals) {
      const s = analysis.signals;
      const homepageUrl = analysis.homepage.url;
      const observations: string[] = [];
      if (s.title) observations.push(`Homepage title: "${s.title}"`);
      if (s.detectedTechnologies.length > 0)
        observations.push(`Detected technologies: ${s.detectedTechnologies.join(", ")}`);
      observations.push(
        `Contact methods on homepage: ${
          [s.hasContactForm && "form", s.hasPhoneLink && "phone link", s.hasEmailLink && "email link"]
            .filter(Boolean)
            .join(", ") || "none found"
        }`,
      );
      observations.push(`Homepage responded in ${analysis.homepage.responseTimeMs ?? "?"}ms over ${analysis.homepage.httpsUsed ? "HTTPS" : "HTTP"}.`);
      if (s.likelyJsRendered)
        observations.push("Homepage appears to be JavaScript-rendered — limited static content was visible to this analysis.");

      for (const statement of observations) {
        combinedEvidence.push({
          statement,
          sourceUrl: homepageUrl,
          sourceType: "WEBSITE_PAGE",
          confidence: 90,
        });
      }
    } else {
      combinedEvidence.push({
        statement: `The website (${company.website}) could not be reached: ${analysis.homepage.error ?? "unknown error"}.`,
        sourceUrl: company.website,
        sourceType: "WEBSITE_PAGE",
        confidence: 100,
      });
    }
  } else {
    combinedEvidence.push({
      statement: "No website is on file for this company.",
      sourceUrl: null,
      sourceType: "MANUAL",
      confidence: 100,
    });
  }

  try {
    await computeWebsiteOpportunity(company.id);
  } catch (err) {
    // Best-effort, same pattern as the other post-audit enrichment
    // steps below — a failure here doesn't invalidate the research.
    console.error(`Website opportunity scoring failed for company ${company.id}:`, err);
  }

  await updateWorkflowRun(jobId, { currentStage: "Business information collected", progress: 45 });

  // --- AI research summary ---
  let ai;
  try {
    ai = await getAIProvider();
  } catch (err) {
    await markFailed(
      jobId,
      job.leadId,
      job.companyId,
      company.name,
      err instanceof Error ? err.message : "No AI provider available.",
    );
    return null;
  }

  const pageDigest =
    fetchedTexts.length > 0
      ? fetchedTexts.map((p) => `--- ${p.url} ---\n${p.text}`).join("\n\n")
      : "(no web content was available — no website on file, or it could not be reached)";

  const systemPrompt = [
    "You are a business research analyst for an AI agency. You produce a structured research report",
    "about a prospective client company, using ONLY the information given to you below.",
    "Never invent facts. If something cannot be determined from the given content, add it to `unknowns`",
    "instead of guessing. Every entry in `keyEvidenceStatements` must be a specific claim that is",
    "actually supported by the provided page content, with the exact sourceUrl it came from.",
    "researchConfidence and every evidence confidence must be an integer from 0 to 100, where 100",
    "means completely certain and 0 means pure guesswork — e.g. a fact stated directly on the",
    "homepage should be around 90-100, not a small number like 5 or 8.",
    "Respond with JSON matching the given schema only.",
  ].join(" ");

  const userMessage = [
    `Company name: ${company.name}`,
    company.industry ? `Known industry: ${company.industry}` : null,
    company.location ? `Known location: ${company.location}` : null,
    company.description ? `Known description: ${company.description}` : null,
    "",
    "Fetched web content:",
    pageDigest,
  ]
    .filter(Boolean)
    .join("\n");

  await updateWorkflowRun(jobId, { currentStage: "AI analysis", progress: 65 });

  let summary;
  try {
    const result = await ai.complete({
      task: "research.summarize",
      systemPrompt,
      messages: [{ role: "user", content: userMessage }],
      responseSchema: researchSummarySchema,
    });
    summary = result.parsed!;
  } catch (err) {
    await markFailed(
      jobId,
      job.leadId,
      job.companyId,
      company.name,
      `AI research analysis failed: ${err instanceof Error ? err.message : String(err)}`,
    );
    return null;
  }

  const report = await db.researchReport.create({
    data: {
      companyId: company.id,
      workflowRunId: jobId,
      summary: summary.summary,
      businessModel: summary.businessModel,
      services: summary.services,
      targetCustomers: summary.targetCustomers,
      industryNotes: summary.industryNotes,
      observedProcesses: summary.observedProcesses as Prisma.InputJsonValue,
      technology: summary.technology as Prisma.InputJsonValue,
      customerExperience: summary.customerExperience,
      automationOpportunities: summary.automationOpportunities as Prisma.InputJsonValue,
      unknowns: summary.unknowns,
      researchConfidence: summary.researchConfidence,
      ...(websiteAuditId ? { websiteAudit: { connect: { id: websiteAuditId } } } : {}),
    },
  });

  // Model-asserted evidence is validated against the pages actually fetched (audit F-09):
  // a cited URL we never retrieved is dropped, weak support is flagged, confidence is capped,
  // and the statement itself is labelled so it can't read as a plain sourced fact.
  let downgraded = 0;
  for (const s of summary.keyEvidenceStatements) {
    const grounded = groundEvidence(s, fetchedTexts);
    if (grounded.status !== "SUPPORTED") downgraded++;
    combinedEvidence.push({
      statement: grounded.statement,
      sourceUrl: grounded.sourceUrl,
      sourceType: grounded.sourceType,
      confidence: grounded.confidence,
    });
  }
  if (downgraded > 0) {
    console.warn(
      `[research] ${downgraded}/${summary.keyEvidenceStatements.length} AI evidence statement(s) were not grounded in fetched pages for company ${company.id}.`,
    );
  }

  // Stage B re-fetches these fresh from the DB rather than receiving
  // them here — it may run as a separate invocation entirely.
  await Promise.all(
    combinedEvidence.map((e) =>
      db.evidence.create({
        data: {
          researchReportId: report.id,
          statement: e.statement,
          sourceUrl: e.sourceUrl ?? undefined,
          sourceType: e.sourceType,
          confidence: e.confidence,
        },
      }),
    ),
  );

  await updateWorkflowRun(jobId, { currentStage: "Evidence collected", progress: 78 });
  return report;
}

async function runResearchStageB(
  jobId: string,
  job: WorkflowRun,
  company: { id: string; name: string },
  report: { id: string; summary: string | null; businessModel: string | null },
) {
  const evidenceRows = await db.evidence.findMany({ where: { researchReportId: report.id } });

  let ai;
  try {
    ai = await getAIProvider();
  } catch (err) {
    await markFailed(
      jobId,
      job.leadId,
      job.companyId,
      company.name,
      err instanceof Error ? err.message : "No AI provider available.",
    );
    return false;
  }

  await updateWorkflowRun(jobId, { currentStage: "Identifying problems", progress: 90 });

  const evidenceList = evidenceRows
    .map((e, i) => `[${i}] ${e.statement}${e.sourceUrl ? ` (source: ${e.sourceUrl})` : ""}`)
    .join("\n");

  const problemSystemPrompt = [
    "You are a business problem-discovery analyst. Given research evidence about a company, identify",
    "genuine operational, sales, customer-support, automation, or website PROBLEMS — meaning friction,",
    "inefficiency, manual/repetitive work, or a missed opportunity. ONLY if the evidence actually",
    "supports them. Do NOT invent problems to justify selling something.",
    "",
    "A problem statement must NOT simply restate a fact from the evidence. A neutral fact by itself",
    "('the site has a contact form', 'they offer nationwide shipping', 'the homepage title is X') is",
    "NOT a problem — do not include it. Only include something that describes an actual inefficiency,",
    "risk, or gap. Example of what NOT to output: statement='Nationwide shipping is available' (this",
    "is just a fact, not a problem). Example of a VALID problem: statement='Orders appear to be taken",
    "by phone with no automated confirmation, which likely means staff time spent on manual order",
    "entry and a higher risk of errors' (this identifies actual friction, grounded in evidence that",
    "phone ordering exists).",
    "",
    "If no problem is well-supported, return an empty problems array — that is a correct, expected",
    "result, not a failure.",
    "Every problem must cite the evidence indexes (from the numbered list given) that support it.",
    "Classify confidence honestly: CONFIRMED_OBSERVATION only for something directly stated in the",
    "evidence, STRONG_INFERENCE for a well-supported deduction, WEAK_INFERENCE for a plausible but",
    "thin guess. The confidence field must be an integer from 0 to 100 (100 = certain), matching the",
    "tier — e.g. CONFIRMED_OBSERVATION should usually be 80-100, not a small number like 6 or 8.",
    "Respond with JSON matching the given schema only.",
  ].join(" ");

  const problemUserMessage = [
    `Company: ${company.name}`,
    `Research summary: ${report.summary ?? "(none)"}`,
    `Business model: ${report.businessModel ?? "(none)"}`,
    "",
    "Numbered evidence:",
    evidenceList || "(no evidence collected)",
  ].join("\n");

  try {
    const result = await ai.complete({
      task: "problem.discover",
      systemPrompt: problemSystemPrompt,
      messages: [{ role: "user", content: problemUserMessage }],
      responseSchema: problemDiscoverySchema,
    });
    const discovered = result.parsed!;

    // A prior attempt at this stage may have been killed mid-loop
    // after inserting some problems but not others — clear them first
    // so a retry can't create duplicates.
    await db.problem.deleteMany({ where: { researchReportId: report.id } });

    for (const p of discovered.problems) {
      const problem = await db.problem.create({
        data: {
          companyId: company.id,
          researchReportId: report.id,
          statement: p.statement,
          whyItMatters: p.whyItMatters,
          potentialImpact: p.potentialImpact,
          confidence: p.confidence,
          confidenceTier: p.confidenceTier,
        },
      });

      const validIndexes = p.evidenceIndexes.filter((i) => i >= 0 && i < evidenceRows.length);
      if (validIndexes.length > 0) {
        await db.problemEvidence.createMany({
          data: validIndexes.map((i) => ({
            problemId: problem.id,
            evidenceId: evidenceRows[i].id,
          })),
        });
      }
    }

    await updateWorkflowRun(jobId, { currentStage: "Problems identified", progress: 92 });
    return true;
  } catch (err) {
    // Research report + evidence are already saved — only problem
    // discovery failed, so this is a partial result, not a total loss.
    await markFailed(
      jobId,
      job.leadId,
      job.companyId,
      company.name,
      `Problem discovery failed (research report was still saved): ${err instanceof Error ? err.message : String(err)}`,
    );
    return false;
  }
}

// Confirmed live: stage C's two AI-driven enrichment calls
// (ensureSolutionMatches, ensureSalesIntelligence) can, between them,
// still exceed the tick budget for some companies — a nudged retry
// just restarts stage C from scratch and hits the same wall forever,
// since neither has its own internal checkpoint. Rather than split
// them into yet more self-chained stages, cap the time actually spent
// on them: past this, skip whatever's left and finalize anyway. Both
// are non-critical enrichment (their own try/catch already treats a
// failure as non-fatal) — unlike opportunity scoring just below, which
// downstream AUTO_PIPELINE outreach drafting genuinely requires, so
// that one runs first and unconditionally, not subject to this budget.
const STAGE_C_ENRICHMENT_BUDGET_MS = 35_000;

async function runResearchStageC(
  jobId: string,
  job: WorkflowRun,
  company: { id: string; name: string },
  report: { id: string },
) {
  // Fast and deterministic (no AI call) — and required by the
  // downstream AUTO_PIPELINE outreach stage — so this always runs,
  // before the two slower enrichment calls that might eat the budget.
  await updateWorkflowRun(jobId, { currentStage: "Scoring opportunity", progress: 94 });
  try {
    await computeOpportunity(report.id);
  } catch (err) {
    console.error(`Opportunity scoring failed for research report ${report.id}:`, err);
  }

  const enrichmentStart = Date.now();

  await updateWorkflowRun(jobId, { currentStage: "Matching solutions", progress: 96 });
  try {
    await ensureSolutionMatches(company.id, report.id);
  } catch (err) {
    // Best-effort enrichment — a failure here doesn't invalidate the
    // research itself, it just means Recommended Solutions is empty
    // until retried (e.g. from the client-report generation flow).
    console.error(`Solution matching failed for research report ${report.id}:`, err);
  }

  if (Date.now() - enrichmentStart < STAGE_C_ENRICHMENT_BUDGET_MS) {
    await updateWorkflowRun(jobId, { currentStage: "Building sales intelligence", progress: 98 });
    try {
      await ensureSalesIntelligence(report.id);
    } catch (err) {
      console.error(`Sales intelligence generation failed for research report ${report.id}:`, err);
    }
  } else {
    console.error(`Skipping sales intelligence for research report ${report.id} — over enrichment time budget.`);
  }

  await updateWorkflowRun(jobId, {
    status: "COMPLETED",
    currentStage: "Research complete",
    progress: 100,
    finishedAt: new Date(),
  });

  if (job.leadId) {
    await db.lead.update({ where: { id: job.leadId }, data: { researchStatus: "DONE" } });
  }

  const problemCount = await db.problem.count({ where: { researchReportId: report.id } });
  await logActivity({
    companyId: company.id,
    leadId: job.leadId ?? undefined,
    type: "RESEARCH_COMPLETED",
    message: `Research completed for ${company.name} — ${problemCount} problem(s) identified.`,
  });
}
