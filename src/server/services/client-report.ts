import { db } from "@/server/db";
import type { Prisma } from "@prisma/client";
import { getAIProvider } from "@/server/providers/get-ai-provider";
import { clientReportContentSchema, clientReportContentUpdateSchema } from "@/lib/validation/reports";
import type { ClientReportContent } from "@/lib/validation/reports";
import { ensureSolutionMatches } from "./solution-matching";
import { logActivity } from "./activity";
import { generateReportToken } from "./report-tokens";
import { getReportCtaConfig } from "./report-config";

const MIN_OBSERVATION_CONFIDENCE = 60;

/**
 * Builds the client-report content via AI, from ONLY business-friendly,
 * already-vetted research facts — no confidence numbers, no internal
 * sales angle, no pricing are ever included in what's sent to the
 * model, on top of the response schema itself having no field for them
 * (see lib/validation/reports.ts). Two independent layers of
 * protection against internal data leaking into a client asset.
 */
async function generateClientReportContent(researchReportId: string): Promise<ClientReportContent> {
  const report = await db.researchReport.findUnique({
    where: { id: researchReportId },
    include: {
      company: true,
      websiteAudit: true,
      evidence: true,
      problems: { orderBy: { confidence: "desc" } },
    },
  });
  if (!report) throw new Error("Research report not found");

  const solutionMatches = await ensureSolutionMatches(report.companyId, researchReportId);
  const topMatch = solutionMatches[0];

  let topAgentCaseStudy: { problem: string; solution: string; approvedClaim: string } | null = null;
  if (topMatch) {
    const link = await db.agentCaseStudy.findFirst({
      where: { agentId: topMatch.agentId },
      include: { caseStudy: true },
    });
    if (link && link.caseStudy.approvedClaims.length > 0) {
      topAgentCaseStudy = {
        problem: link.caseStudy.problem,
        solution: link.caseStudy.solution,
        approvedClaim: link.caseStudy.approvedClaims[0],
      };
    }
  }

  const wellSupportedEvidence = report.evidence.filter((e) => e.confidence >= MIN_OBSERVATION_CONFIDENCE);
  const wellSupportedProblems = report.problems.filter(
    (p) => p.confidenceTier !== "WEAK_INFERENCE",
  );

  const ai = await getAIProvider();

  const systemPrompt = [
    "You write client-facing business consulting reports for Vertixes Global, an AI automation",
    "agency. The reader is the prospective client, not Vertixes staff. Write in plain, confident,",
    "non-technical business language. Never mention confidence scores, internal strategy, pricing,",
    "or anything about Vertixes' sales process. Never fabricate facts, results, or capabilities —",
    "use only what's given below. Use hedging language ('we observed', 'this may indicate') when the",
    "underlying finding is an inference rather than a directly confirmed fact. Keep it concise and",
    "focused on business impact, not technical detail. Respond with JSON matching the given schema only.",
  ].join(" ");

  const userMessage = [
    `Company: ${report.company.name}`,
    report.company.industry ? `Industry: ${report.company.industry}` : null,
    `Business summary: ${report.summary ?? "Not enough public information was available."}`,
    "",
    "Well-supported observations (only use these, do not add others):",
    wellSupportedEvidence.length > 0
      ? wellSupportedEvidence.map((e) => `- ${e.statement}`).join("\n")
      : "(no observations met the evidence bar)",
    "",
    "Identified problems/opportunities (only reference these, do not invent more):",
    wellSupportedProblems.length > 0
      ? wellSupportedProblems.map((p) => `- ${p.statement}: ${p.whyItMatters ?? ""}`).join("\n")
      : "(no well-supported problems were identified)",
    "",
    report.websiteAudit
      ? `Website audit: overall score ${report.websiteAudit.overallScore ?? "not measured"}/100. Top issues: ${
          Array.isArray(report.websiteAudit.topProblems) ? (report.websiteAudit.topProblems as string[]).join("; ") : "none"
        }`
      : "No website was found for this company during research.",
    "",
    topMatch
      ? `Recommended solution (real Vertixes product — use exactly this, do not alter capabilities): name="${topMatch.agent.name}", description="${topMatch.agent.description}", capabilities=${topMatch.agent.capabilities.join(", ")}, integrations=${topMatch.agent.integrations.join(", ")}`
      : "No confident solution match was found in the current product inventory.",
    topAgentCaseStudy
      ? `Approved case study to optionally reference (verbatim claim only): problem="${topAgentCaseStudy.problem}", solution="${topAgentCaseStudy.solution}", approvedClaim="${topAgentCaseStudy.approvedClaim}"`
      : "No approved case study is available for this solution — omit the case study section (set caseStudy to null).",
  ]
    .filter(Boolean)
    .join("\n");

  const res = await ai.complete({
    task: "report.client_generate",
    systemPrompt,
    messages: [{ role: "user", content: userMessage }],
    responseSchema: clientReportContentSchema,
  });

  // companyName and reportDate are objective facts the app already
  // knows — never trust an LLM for them (small models will otherwise
  // hallucinate a plausible-looking but wrong date).
  return {
    ...res.parsed!,
    companyName: report.company.name,
    reportDate: new Date().toLocaleDateString("en-US", {
      year: "numeric",
      month: "long",
      day: "numeric",
    }),
  };
}

export async function createClientReport(companyId: string) {
  const report = await db.researchReport.findFirst({
    where: { companyId },
    orderBy: { createdAt: "desc" },
  });
  if (!report) throw new Error("No research report exists for this company yet.");

  const cta = getReportCtaConfig();

  const clientReport = await db.clientReport.create({
    data: {
      companyId,
      researchReportId: report.id,
      status: "GENERATING",
      ctaUrl: cta.url,
      ctaLabel: cta.label,
    },
  });

  let content: ClientReportContent;
  try {
    content = await generateClientReportContent(report.id);
  } catch (err) {
    await db.clientReport.delete({ where: { id: clientReport.id } });
    throw new Error(
      `Client report generation failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  const version = await db.clientReportVersion.create({
    data: {
      clientReportId: clientReport.id,
      versionNumber: 1,
      content: content as unknown as Prisma.InputJsonValue,
      changeNote: "Generated from research",
    },
  });

  const updated = await db.clientReport.update({
    where: { id: clientReport.id },
    data: { status: "PENDING_APPROVAL" },
  });

  await logActivity({
    companyId,
    type: "CLIENT_REPORT_GENERATED",
    message: `Client report drafted for ${(await db.company.findUnique({ where: { id: companyId } }))?.name ?? "company"} — pending approval.`,
  });

  return { clientReport: updated, version };
}

export async function regenerateClientReport(clientReportId: string) {
  const clientReport = await db.clientReport.findUnique({ where: { id: clientReportId } });
  if (!clientReport) throw new Error("Client report not found");

  const content = await generateClientReportContent(clientReport.researchReportId);

  const latest = await db.clientReportVersion.findFirst({
    where: { clientReportId },
    orderBy: { versionNumber: "desc" },
  });
  const nextVersion = (latest?.versionNumber ?? 0) + 1;

  const version = await db.clientReportVersion.create({
    data: {
      clientReportId,
      versionNumber: nextVersion,
      content: content as unknown as Prisma.InputJsonValue,
      changeNote: "Regenerated after additional research",
    },
  });

  await db.clientReport.update({
    where: { id: clientReportId },
    data: { status: "PENDING_APPROVAL", approvedById: null, approvedAt: null },
  });

  return version;
}

export async function editClientReportContent(
  clientReportId: string,
  partial: Partial<ClientReportContent>,
) {
  const parsed = clientReportContentUpdateSchema.parse(partial);

  const clientReport = await db.clientReport.findUnique({ where: { id: clientReportId } });
  if (!clientReport) throw new Error("Client report not found");

  const latest = await db.clientReportVersion.findFirst({
    where: { clientReportId },
    orderBy: { versionNumber: "desc" },
  });
  if (!latest) throw new Error("No existing version to edit");

  const merged = { ...(latest.content as object), ...parsed };
  const validated = clientReportContentSchema.parse(merged);

  const version = await db.clientReportVersion.create({
    data: {
      clientReportId,
      versionNumber: latest.versionNumber + 1,
      content: validated as unknown as Prisma.InputJsonValue,
      changeNote: "Edited",
    },
  });

  await db.clientReport.update({
    where: { id: clientReportId },
    data: { status: "PENDING_APPROVAL", approvedById: null, approvedAt: null },
  });

  return version;
}

export async function approveClientReport(clientReportId: string, userId: string) {
  const clientReport = await db.clientReport.findUnique({ where: { id: clientReportId } });
  if (!clientReport) throw new Error("Client report not found");
  if (clientReport.status !== "PENDING_APPROVAL") {
    throw new Error(`Cannot approve a report in status ${clientReport.status}`);
  }

  const updated = await db.clientReport.update({
    where: { id: clientReportId },
    data: { status: "APPROVED", approvedById: userId, approvedAt: new Date() },
  });

  await logActivity({
    companyId: clientReport.companyId,
    type: "CLIENT_REPORT_APPROVED",
    message: "Client report approved.",
  });

  return updated;
}

export async function publishClientReport(clientReportId: string) {
  const clientReport = await db.clientReport.findUnique({ where: { id: clientReportId } });
  if (!clientReport) throw new Error("Client report not found");
  // ARCHIVED is allowed too: revoking only hides an already-approved
  // report, it doesn't invalidate the approval — re-publishing the
  // same (still latest) version needs no fresh approval. Editing or
  // regenerating after a revoke creates a new version and resets
  // status to PENDING_APPROVAL as usual, so this can't be used to
  // sneak an unapproved edit back online.
  if (clientReport.status !== "APPROVED" && clientReport.status !== "ARCHIVED") {
    throw new Error(`Cannot publish a report in status ${clientReport.status} — approve it first.`);
  }

  const latest = await db.clientReportVersion.findFirst({
    where: { clientReportId },
    orderBy: { versionNumber: "desc" },
  });
  if (!latest) throw new Error("No version to publish");

  const publicToken = clientReport.publicToken ?? generateReportToken();

  const updated = await db.clientReport.update({
    where: { id: clientReportId },
    data: {
      status: "PUBLISHED",
      publicToken,
      publishedVersionId: latest.id,
      publishedAt: new Date(),
      revokedAt: null,
    },
  });

  await logActivity({
    companyId: clientReport.companyId,
    type: "CLIENT_REPORT_PUBLISHED",
    message: "Client report published — private link is now live.",
  });

  return updated;
}

export async function revokeClientReport(clientReportId: string) {
  const clientReport = await db.clientReport.findUnique({ where: { id: clientReportId } });
  if (!clientReport) throw new Error("Client report not found");

  const updated = await db.clientReport.update({
    where: { id: clientReportId },
    data: { status: "ARCHIVED", revokedAt: new Date() },
  });

  await logActivity({
    companyId: clientReport.companyId,
    type: "CLIENT_REPORT_REVOKED",
    message: "Client report revoked — private link is no longer accessible.",
  });

  return updated;
}

export async function getClientReportForCompany(companyId: string) {
  const clientReport = await db.clientReport.findFirst({
    where: { companyId },
    orderBy: { createdAt: "desc" },
    include: {
      versions: { orderBy: { versionNumber: "desc" } },
      publishedVersion: true,
      approvedBy: { select: { id: true, name: true } },
    },
  });
  if (!clientReport) return null;

  const [viewCount, ctaClickCount, lastView] = await Promise.all([
    db.reportEvent.count({ where: { clientReportId: clientReport.id, type: "VIEWED" } }),
    db.reportEvent.count({ where: { clientReportId: clientReport.id, type: "CTA_CLICKED" } }),
    db.reportEvent.findFirst({
      where: { clientReportId: clientReport.id, type: "VIEWED" },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  return {
    clientReport,
    analytics: {
      viewCount,
      ctaClickCount,
      lastViewedAt: lastView?.createdAt ?? null,
    },
  };
}

export async function getPublicClientReportByToken(token: string) {
  const clientReport = await db.clientReport.findUnique({
    where: { publicToken: token },
    include: { publishedVersion: true, company: true },
  });
  if (!clientReport || clientReport.status !== "PUBLISHED" || !clientReport.publishedVersion) {
    return null;
  }

  await db.reportEvent.create({ data: { clientReportId: clientReport.id, type: "VIEWED" } });

  return clientReport;
}

export async function recordCtaClick(clientReportId: string) {
  await db.reportEvent.create({ data: { clientReportId, type: "CTA_CLICKED" } });
}
