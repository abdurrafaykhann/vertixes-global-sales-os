import crypto from "crypto";
import { after } from "next/server";
import type { Prisma } from "@prisma/client";
import { db } from "@/server/db";
import { getAIProvider } from "@/server/providers/get-ai-provider";
import { getLatestResearchBundle } from "./research-retrieval";
import { logActivity } from "./activity";
import { websiteConceptResultSchema } from "@/lib/validation/website-concept";
import { getAppBaseUrl } from "@/lib/app-url";
import { hasPlaceholderText } from "./outreach-quality";

function generatePreviewToken(): string {
  return crypto.randomBytes(24).toString("base64url");
}

export function previewUrlFor(previewToken: string): string {
  return `${getAppBaseUrl()}/preview/website/${previewToken}`;
}

/**
 * Creates the WebsiteConcept row immediately (so the caller gets an id
 * and previewToken to poll/link right away) and runs the AI generation
 * detached — same fire-and-forget-but-`after()`-guaranteed shape as
 * startResearch(). See research.ts for why after() matters on Vercel.
 */
export async function startWebsiteConceptGeneration(leadId: string) {
  const lead = await db.lead.findUnique({ where: { id: leadId }, include: { company: true } });
  if (!lead) throw new Error("Lead not found");

  const concept = await db.websiteConcept.create({
    data: {
      companyId: lead.companyId,
      leadId: lead.id,
      status: "GENERATING",
      previewToken: generatePreviewToken(),
    },
  });

  after(async () => {
    try {
      await runWebsiteConceptGeneration(concept.id);
    } catch (err) {
      console.error(`Website concept generation ${concept.id} crashed:`, err);
    }
  });

  return concept;
}

async function markFailed(conceptId: string, companyId: string, leadId: string | null, companyName: string, message: string) {
  await db.websiteConcept.update({ where: { id: conceptId }, data: { status: "FAILED", errorMessage: message } });
  await logActivity({
    companyId,
    leadId: leadId ?? undefined,
    type: "WEBSITE_CONCEPT_FAILED",
    message: `Website concept generation failed for ${companyName}: ${message}`,
  });
}

async function runWebsiteConceptGeneration(conceptId: string) {
  const concept = await db.websiteConcept.findUnique({ where: { id: conceptId }, include: { company: true } });
  if (!concept) return;
  const company = concept.company;

  const bundle = await getLatestResearchBundle(company.id);

  // A concept must be grounded in real business info — without either a
  // research report or at least a stored description there is nothing
  // genuine to build it from, so this fails honestly rather than
  // fabricating generic filler.
  if (!bundle && !company.description) {
    await markFailed(
      conceptId,
      company.id,
      concept.leadId,
      company.name,
      "No research report or business description on file — run Research first so the concept can be grounded in real business info.",
    );
    return;
  }

  let ai;
  try {
    ai = await getAIProvider();
  } catch (err) {
    await markFailed(conceptId, company.id, concept.leadId, company.name, err instanceof Error ? err.message : "No AI provider available.");
    return;
  }

  const websiteContext = company.website
    ? [
        `This company already has a website: ${company.website}. This is a REDESIGN concept, not a new site.`,
        bundle?.websiteAudit
          ? `Existing website audit score: ${bundle.websiteAudit.overallScore ?? "unknown"}/100. Top problems on the current site: ${JSON.stringify(bundle.websiteAudit.topProblems ?? [])}.`
          : "No website audit is on file yet for the existing site.",
      ].join(" ")
    : "This company has no website on file — this is a NEW SITE concept, not a redesign.";

  const problemList =
    bundle && bundle.problems.length > 0
      ? bundle.problems.map((p, i) => `[${i}] ${p.statement}${p.whyItMatters ? ` — ${p.whyItMatters}` : ""}`).join("\n")
      : "(no confirmed problems on file)";

  const systemPrompt = [
    "You are a web strategist for Vertixes Global, an AI automation agency, producing a website",
    "concept pitch used to sell a prospect on a new or redesigned site. Ground every claim ONLY in the",
    "business information given below — never invent details about the company's products, customers,",
    "achievements, or numbers that are not stated. If the given information is thin, keep the concept",
    "correspondingly general rather than inventing specifics to fill it out. sections must be 3 to 7",
    "concrete page/section ideas (e.g. Homepage, Services, Case Studies) each with a real purpose tied",
    "to this specific business, not generic web-design boilerplate. groundedFacts must list, verbatim",
    "or near-verbatim, the specific facts from the given information that this concept is based on —",
    "if you cannot point to any, the concept is not grounded enough. redesignPitch is a short paragraph",
    "(under 120 words) written for a cold outreach email, pitching this concept specifically — no",
    "fabricated numbers, testimonials, or timelines. redesignPitch must be complete, ready-to-send prose —",
    "never include a bracketed placeholder like \"[Your Name]\" or \"[Company]\"; if it needs a sign-off,",
    "sign as \"The Vertixes Global team\". Respond with JSON matching the given schema only.",
  ].join(" ");

  const userMessage = [
    `Company: ${company.name}`,
    company.industry ? `Industry: ${company.industry}` : null,
    company.location ? `Location: ${company.location}` : null,
    company.description ? `Known description: ${company.description}` : null,
    bundle?.businessModel ? `Business model: ${bundle.businessModel}` : null,
    bundle?.services ? `Services: ${bundle.services}` : null,
    bundle?.targetCustomers ? `Target customers: ${bundle.targetCustomers}` : null,
    "",
    websiteContext,
    "",
    "Numbered problems:",
    problemList,
  ]
    .filter(Boolean)
    .join("\n");

  let result;
  try {
    const res = await ai.complete({
      task: "website.concept",
      systemPrompt,
      messages: [{ role: "user", content: userMessage }],
      responseSchema: websiteConceptResultSchema,
    });
    result = res.parsed!;
  } catch (err) {
    await markFailed(conceptId, company.id, concept.leadId, company.name, `AI generation failed: ${err instanceof Error ? err.message : String(err)}`);
    return;
  }

  // Structural check, not just a prompt instruction — caught a real
  // "[Your Name]" placeholder leaking into a generated pitch during
  // testing. Same defense-in-depth pattern as outreach's quality gate.
  if (hasPlaceholderText(result.redesignPitch) || hasPlaceholderText(result.headline) || hasPlaceholderText(result.subheadline)) {
    await markFailed(
      conceptId,
      company.id,
      concept.leadId,
      company.name,
      "Generated concept contained an unfilled placeholder (e.g. \"[Your Name]\") — try regenerating.",
    );
    return;
  }

  await db.websiteConcept.update({
    where: { id: conceptId },
    data: {
      status: "READY",
      researchReportId: bundle?.id,
      headline: result.headline,
      subheadline: result.subheadline,
      redesignPitch: result.redesignPitch,
      sections: result.sections as Prisma.InputJsonValue,
      styleDirection: result.styleDirection,
      colorPalette: result.colorPalette as Prisma.InputJsonValue,
      groundedFacts: result.groundedFacts,
    },
  });

  await logActivity({
    companyId: company.id,
    leadId: concept.leadId ?? undefined,
    type: "WEBSITE_CONCEPT_GENERATED",
    message: `Website concept generated for ${company.name}.`,
  });
}

export async function getLatestReadyConcept(companyId: string) {
  return db.websiteConcept.findFirst({ where: { companyId, status: "READY" }, orderBy: { createdAt: "desc" } });
}

export async function listWebsiteConceptsForLead(leadId: string) {
  return db.websiteConcept.findMany({ where: { leadId }, orderBy: { createdAt: "desc" } });
}

export async function listWebsiteConcepts() {
  return db.websiteConcept.findMany({
    orderBy: { createdAt: "desc" },
    include: { company: true, lead: true },
  });
}

export async function getConceptByToken(previewToken: string) {
  return db.websiteConcept.findUnique({ where: { previewToken }, include: { company: true } });
}
