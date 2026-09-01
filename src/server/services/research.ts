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
import type { Prisma } from "@prisma/client";
import { after } from "next/server";

const MAX_PAGE_TEXT_CHARS = 6000;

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
  const start = Date.now();
  let finalJob = await getWorkflowRun(job.id);
  while (finalJob && (finalJob.status === "QUEUED" || finalJob.status === "RUNNING") && Date.now() - start < timeoutMs) {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    finalJob = await getWorkflowRun(job.id);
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

async function runResearchPipeline(jobId: string) {
  const job = await getWorkflowRun(jobId);
  if (!job) return;

  const company = await db.company.findUnique({ where: { id: job.companyId } });
  if (!company) {
    await markFailed(jobId, job.leadId, job.companyId, "unknown company", "Company not found.");
    return;
  }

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
    return;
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
    return;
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

  for (const s of summary.keyEvidenceStatements) {
    combinedEvidence.push({
      statement: s.statement,
      sourceUrl: s.sourceUrl || null,
      sourceType: s.sourceUrl ? "WEBSITE_PAGE" : "MANUAL",
      confidence: s.confidence,
    });
  }

  const evidenceRows = await Promise.all(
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

  // --- Problem discovery ---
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
    `Research summary: ${report.summary}`,
    `Business model: ${report.businessModel}`,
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

    await updateWorkflowRun(jobId, { currentStage: "Matching solutions", progress: 94 });
    try {
      await ensureSolutionMatches(company.id, report.id);
    } catch (err) {
      // Best-effort enrichment — a failure here doesn't invalidate the
      // research itself, it just means Recommended Solutions is empty
      // until retried (e.g. from the client-report generation flow).
      console.error(`Solution matching failed for research report ${report.id}:`, err);
    }

    await updateWorkflowRun(jobId, { currentStage: "Building sales intelligence", progress: 97 });
    try {
      await ensureSalesIntelligence(report.id);
    } catch (err) {
      console.error(`Sales intelligence generation failed for research report ${report.id}:`, err);
    }

    await updateWorkflowRun(jobId, { currentStage: "Scoring opportunity", progress: 99 });
    try {
      await computeOpportunity(report.id);
    } catch (err) {
      // Best-effort, same pattern as solution matching / sales
      // intelligence above — a scoring failure doesn't invalidate the
      // research itself.
      console.error(`Opportunity scoring failed for research report ${report.id}:`, err);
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

    await logActivity({
      companyId: company.id,
      leadId: job.leadId ?? undefined,
      type: "RESEARCH_COMPLETED",
      message: `Research completed for ${company.name} — ${discovered.problems.length} problem(s) identified.`,
    });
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
  }
}
