import { db } from "@/server/db";
import { getAIProvider } from "@/server/providers/get-ai-provider";
import { salesIntelligenceResultSchema } from "@/lib/validation/reports";

/**
 * Internal-only sales strategy layer. Never referenced by client
 * report generation — see lib/validation/reports.ts for why that's
 * structurally enforced, not just a convention.
 */
export async function ensureSalesIntelligence(researchReportId: string) {
  const existing = await db.salesIntelligence.findUnique({ where: { researchReportId } });
  if (existing) return existing;

  const report = await db.researchReport.findUnique({
    where: { id: researchReportId },
    include: { company: true, problems: { orderBy: { confidence: "desc" } } },
  });
  if (!report) throw new Error("Research report not found");

  const ai = await getAIProvider();

  const problemList =
    report.problems.length > 0
      ? report.problems
          .map((p, i) => `[${i}] ${p.statement} (confidence ${p.confidence}%, ${p.confidenceTier})`)
          .join("\n")
      : "(no confirmed problems were identified)";

  const systemPrompt = [
    "You are an internal sales strategist for Vertixes Global, an AI automation agency. Given",
    "research about a prospect, produce internal-only sales intelligence — this is never shown to",
    "the prospect. Base it only on the research given; do not invent budget figures or facts not",
    "supported by the research. Reference problems only by their index in the numbered list given.",
    "opportunityScore must be an integer from 0 to 100 (100 = extremely strong opportunity), not a",
    "small number like 5 or 7 — weigh problem severity, evidence confidence, and solution fit.",
    "Respond with JSON matching the given schema only.",
  ].join(" ");

  const userMessage = [
    `Company: ${report.company.name}`,
    `Research summary: ${report.summary ?? "(none)"}`,
    `Business model: ${report.businessModel ?? "(unknown)"}`,
    "",
    "Numbered problems:",
    problemList,
  ].join("\n");

  const res = await ai.complete({
    task: "strategy.generate",
    systemPrompt,
    messages: [{ role: "user", content: userMessage }],
    responseSchema: salesIntelligenceResultSchema,
  });
  const result = res.parsed!;

  const primaryProblem =
    result.primaryProblemIndex !== null ? report.problems[result.primaryProblemIndex] : undefined;
  const secondaryProblem =
    result.secondaryProblemIndex !== null ? report.problems[result.secondaryProblemIndex] : undefined;

  return db.salesIntelligence.create({
    data: {
      researchReportId,
      opportunityScore: result.opportunityScore,
      salesAngle: result.salesAngle,
      primaryProblemId: primaryProblem?.id,
      secondaryProblemId: secondaryProblem?.id,
      recommendedCta: result.recommendedCta,
      likelyObjections: result.likelyObjections,
      talkingPoints: result.talkingPoints,
      internalNotes: result.internalNotes,
    },
  });
}
