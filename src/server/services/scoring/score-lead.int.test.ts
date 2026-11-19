import { afterAll, beforeEach, expect, it } from "vitest";
import { describeDb, resetDb } from "@/test/db";
import { db } from "@/server/db";
import { ingestLead } from "../lead-ingestion";
import { recordFact, scrapedDescriptor } from "../provenance";
import { enrichLead } from "../enrichment/enrich-lead";
import { parseBreakdown } from "./lead-score";
import { rescoreIfScored, scoreLead } from "./score-lead";

async function makeLead() {
  const campaign = await db.campaign.create({ data: { name: "C", industry: "dentist", location: "Leeds", targetLeadCount: 5 } });
  const r = await ingestLead({
    company: { name: "Smile Dental", website: "https://smile.example", industry: "Dentist", location: "Leeds, UK" },
    contact: { name: "Dr Jo", email: "jo@smile.example" },
    campaignId: campaign.id,
    sourceType: "MANUAL",
  });
  return { leadId: r.leadId!, contactId: r.contactId! };
}

describeDb("lead scoring against real Postgres", () => {
  beforeEach(async () => {
    await resetDb();
  });
  afterAll(async () => {
    await db.$disconnect();
  });

  it("stores the breakdown and the headline score together, and they agree", async () => {
    const { leadId } = await makeLead();
    const b = await scoreLead(leadId, { ai: { score: 70, reasoning: "Local clinic" } });
    const lead = await db.lead.findUniqueOrThrow({ where: { id: leadId } });
    expect(lead.leadScore).toBe(b.score);
    expect(parseBreakdown(lead.scoreBreakdown)?.score).toBe(b.score);
    expect(lead.scoredAt).not.toBeNull();
    expect(b.components.find((c) => c.key === "ai")?.detail).toContain("Local clinic");
    expect(b.components.find((c) => c.key === "industryFit")?.points).toBe(15);
  });

  it("verified provenance raises contactability", async () => {
    const { leadId, contactId } = await makeLead();
    const before = (await scoreLead(leadId)).components.find((c) => c.key === "contactability")!.points;
    await recordFact({ entityType: "Contact", entityId: contactId, field: "email", value: "jo@smile.example", ...scrapedDescriptor("https://smile.example/contact") });
    const after = (await scoreLead(leadId)).components.find((c) => c.key === "contactability")!.points;
    expect(after - before).toBe(6); // 14 verified vs 8 unverified
  });

  it("rescoring keeps the previous AI assessment without a new AI call", async () => {
    const { leadId } = await makeLead();
    await scoreLead(leadId, { ai: { score: 90, reasoning: "Strong" } });
    const again = await scoreLead(leadId);
    expect(again.aiInput).toEqual({ score: 90, reasoning: "Strong" });
  });

  it("rescoreIfScored never creates a score for an unscored lead (the pipeline relies on that)", async () => {
    const { leadId } = await makeLead();
    expect(await rescoreIfScored(leadId)).toBeNull();
    expect((await db.lead.findUniqueOrThrow({ where: { id: leadId } })).leadScore).toBeNull();
  });

  it("enrichment updates an existing score when it finds something new, and leaves an unscored lead alone", async () => {
    const { leadId } = await makeLead();
    const site = (html: string) => ({
      fetchPage: async (url: string) => ({
        ok: true, status: 200, finalUrl: url, contentType: "text/html", text: html,
        truncated: false, blockedByRobots: false, error: null, durationMs: 1,
      }),
      checkEmail: async () => ({ status: "MX_FOUND" as const, isRole: false }),
    });
    await enrichLead(leadId, site("<p>nothing here</p>")); // unscored lead: stays unscored
    expect((await db.lead.findUniqueOrThrow({ where: { id: leadId } })).leadScore).toBeNull();

    await scoreLead(leadId, { ai: { score: 50, reasoning: "x" } });
    const stored = (await db.lead.findUniqueOrThrow({ where: { id: leadId } })).leadScore!;
    const result = await enrichLead(leadId, site(`<a href="tel:+44 113 496 0000">c</a>`));
    expect(result.phonesAdded).toBe(1);
    const after = await db.lead.findUniqueOrThrow({ where: { id: leadId } });
    expect(after.leadScore!).toBeGreaterThan(stored);
    expect(parseBreakdown(after.scoreBreakdown)?.aiInput).toEqual({ score: 50, reasoning: "x" });
  });
});
