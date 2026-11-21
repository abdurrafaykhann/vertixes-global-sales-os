import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { describeDb, resetDb } from "@/test/db";
import { db } from "@/server/db";
import { setSetting } from "@/server/services/settings";
import { buildReportCsv, REPORT_NAMES } from "./export";
import { AI_PRICES_KEY, getActivitySeries, getAiUsage, getDeliverability, getFunnel, getPerformance, getPipeline } from "./metrics";
import { resolveRange } from "./range";

const RANGE = resolveRange({ from: "2026-03-01", to: "2026-03-31" });
let userId: string;
let seq = 0;

/** A lead added in March, optionally with a sent first email (and what happened to it). */
async function lead(o: {
  status?: "NEW" | "OUTREACH" | "REPLIED" | "MEETING";
  researched?: boolean;
  createdAt?: string;
  sent?: { at: string; angle: "OPPORTUNITY" | "PROBLEM"; framework?: "OBSERVATION" | "QUESTION"; bounced?: boolean; reply?: "INTERESTED" | "UNSUBSCRIBE"; accountId?: string };
}) {
  const n = ++seq;
  const company = await db.company.create({ data: { name: `Co ${n}`, domain: `co${n}.example`, industry: "dentist" } });
  const l = await db.lead.create({
    data: { companyId: company.id, status: o.status ?? "NEW", researchStatus: o.researched ? "DONE" : "PENDING", createdAt: new Date(o.createdAt ?? "2026-03-05T10:00:00Z") },
  });
  if (!o.sent) return l;
  const report = await db.researchReport.create({ data: { companyId: company.id, unknowns: [] } });
  const opp = await db.opportunity.create({
    data: { companyId: company.id, leadId: l.id, researchReportId: report.id, businessFitScore: 1, problemSeverityScore: 1, solutionFitScore: 1, budgetPotentialScore: 1, evidenceConfidenceScore: 1, contactabilityScore: 1, totalScore: 50, tier: "HIGH", weightsSnapshot: {} },
  });
  const out = await db.outreach.create({
    data: {
      opportunityId: opp.id, leadId: l.id, companyId: company.id, status: "SENT", subject: "s", body: "b", citedFacts: ["x"], sentAt: new Date(o.sent.at), approvedById: userId,
      angle: o.sent.angle, framework: o.sent.framework ?? null, emailAccountId: o.sent.accountId ?? null, bouncedAt: o.sent.bounced ? new Date(o.sent.at) : null,
    },
  });
  if (o.sent.reply) {
    const conv = await db.conversation.create({ data: { outreachId: out.id, leadId: l.id, companyId: company.id, status: o.sent.reply === "UNSUBSCRIBE" ? "UNSUBSCRIBED" : "ACTIVE" } });
    await db.message.create({ data: { conversationId: conv.id, direction: "INBOUND", subject: "Re", body: "reply", intent: o.sent.reply, receivedAt: new Date(o.sent.at) } });
  }
  return l;
}

describeDb("reports against real Postgres", () => {
  beforeEach(async () => {
    await resetDb();
    userId = (await db.user.create({ data: { email: "r@example.test", name: "R", passwordHash: "x" } })).id;
  });
  afterAll(async () => {
    await db.$disconnect();
  });

  async function seed() {
    // 6 leads added in March; leads outside the range must not count.
    await lead({});
    await lead({ researched: true });
    await lead({ researched: true, status: "OUTREACH", sent: { at: "2026-03-06T09:00:00Z", angle: "OPPORTUNITY", framework: "OBSERVATION" } });
    await lead({ researched: true, status: "REPLIED", sent: { at: "2026-03-06T10:00:00Z", angle: "OPPORTUNITY", framework: "OBSERVATION", reply: "INTERESTED" } });
    await lead({ researched: true, status: "MEETING", sent: { at: "2026-03-07T10:00:00Z", angle: "PROBLEM", framework: "QUESTION", reply: "INTERESTED" } });
    await lead({ researched: true, status: "OUTREACH", sent: { at: "2026-03-08T10:00:00Z", angle: "PROBLEM", framework: "QUESTION", bounced: true } });
    await lead({ createdAt: "2026-02-28T23:59:59Z", researched: true }); // before the range
    await lead({ createdAt: "2026-04-01T00:00:00Z" }); // exactly `to`: excluded
  }

  it("funnel counts only leads added in the range, with hand-computed stages", async () => {
    await seed();
    const f = await getFunnel(RANGE);
    // added 6; researched 5 (all but the first); emailed 4; replied 2 (REPLIED + MEETING); meeting 1; won 0
    expect(f.map((s) => s.count)).toEqual([6, 5, 4, 2, 1, 0]);
  });

  it("performance by angle matches the seeded outcomes", async () => {
    await seed();
    const rows = await getPerformance(RANGE, "angle");
    const by = Object.fromEntries(rows.map((r) => [r.key, r]));
    // OPPORTUNITY: 2 sent, 1 replied. PROBLEM: 2 sent, 1 replied, 1 bounced, 1 meeting.
    expect(by.OPPORTUNITY).toMatchObject({ sent: 2, replied: 1, bounced: 0, meetings: 0, replyRate: 0.5 });
    expect(by.PROBLEM).toMatchObject({ sent: 2, replied: 1, bounced: 1, meetings: 1, bounceRate: 0.5, meetingRate: 0.5 });
  });

  it("emails sent outside the range are not counted, and the boundary is half-open", async () => {
    await lead({ status: "OUTREACH", sent: { at: "2026-02-28T23:59:59Z", angle: "PROBLEM" } });
    await lead({ status: "OUTREACH", sent: { at: "2026-04-01T00:00:00Z", angle: "PROBLEM" } });
    await lead({ status: "OUTREACH", sent: { at: "2026-03-31T23:59:59Z", angle: "PROBLEM" } });
    const rows = await getPerformance(RANGE, "angle");
    expect(rows).toHaveLength(1);
    expect(rows[0].sent).toBe(1);
  });

  it("deliverability groups by inbox, labels the default mailbox, and says complaints are not tracked", async () => {
    const acct = await db.emailAccount.create({ data: { label: "Sales inbox", smtpHost: "h", smtpUser: "u", smtpPasswordEnc: "x" } });
    await lead({ status: "OUTREACH", sent: { at: "2026-03-06T09:00:00Z", angle: "PROBLEM", accountId: acct.id, bounced: true } });
    await lead({ status: "OUTREACH", sent: { at: "2026-03-06T09:00:00Z", angle: "PROBLEM" } });
    const d = await getDeliverability(RANGE);
    expect(d.complaintsTracked).toBe(false);
    expect(d.rows.map((r) => r.label).sort()).toEqual(["Default mailbox (from settings)", "Sales inbox"]);
    expect(d.rows.find((r) => r.label === "Sales inbox")).toMatchObject({ sent: 1, bounced: 1, bounceRate: 1 });
  });

  it("activity series buckets leads by day with zero-filled gaps", async () => {
    await seed();
    const a = await getActivitySeries(RANGE);
    expect(a.granularity).toBe("day");
    const leads = a.series.find((s) => s.key === "leads")!;
    expect(leads.points).toHaveLength(31);
    expect(leads.total).toBe(6);
    expect(leads.points[4].value).toBe(6); // 5 March
    expect(leads.points.filter((p) => p.value === 0)).toHaveLength(30);
  });

  it("pipeline counts deals opened and closed in the range", async () => {
    const l = await lead({});
    await db.deal.create({ data: { name: "A", leadId: l.id, companyId: l.companyId, stage: "WON", valueMinor: 100_000, createdAt: new Date("2026-03-02T00:00:00Z"), closedAt: new Date("2026-03-09T00:00:00Z") } });
    await db.deal.create({ data: { name: "B", leadId: l.id, companyId: l.companyId, stage: "LOST", valueMinor: 5_000, createdAt: new Date("2026-03-03T00:00:00Z"), closedAt: new Date("2026-03-04T00:00:00Z") } });
    const p = await getPipeline(RANGE, new Date("2026-03-31T00:00:00Z"));
    expect(p.created.count).toBe(2);
    expect(p.won).toEqual({ count: 1, valueMinor: 100_000 });
    expect(p.lost.count).toBe(1);
    expect(p.winRate).toBe(0.5);
  });

  it("AI cost uses the price table and labels unpriced calls instead of guessing", async () => {
    await setSetting(AI_PRICES_KEY, { "groq/llama": { inputPerMillion: 100, outputPerMillion: 200, currency: "GBP" } });
    const at = new Date("2026-03-10T00:00:00Z");
    await db.aiRun.createMany({
      data: [
        { task: "DRAFT", provider: "groq", model: "llama", status: "SUCCESS", promptTokens: 1_000_000, completionTokens: 500_000, latencyMs: 100, createdAt: at },
        { task: "DRAFT", provider: "other", model: "x", status: "FAILED", promptTokens: 10, completionTokens: 0, latencyMs: 300, createdAt: at },
        { task: "DRAFT", provider: "groq", model: "llama", status: "SUCCESS", promptTokens: 1, completionTokens: 1, latencyMs: 100, createdAt: new Date("2026-05-01T00:00:00Z") }, // out of range
      ],
    });
    const u = await getAiUsage(RANGE);
    expect(u.total).toMatchObject({ calls: 2, failures: 1, costMinor: 200, unpricedCalls: 1 });
    expect(u.costIsPartial).toBe(true);
  });

  it("every CSV report builds, has a header, and a hostile name cannot become a formula", async () => {
    await seed();
    const evil = '=HYPERLINK("http://evil")';
    const acct = await db.emailAccount.create({ data: { label: evil, smtpHost: "h", smtpUser: "u", smtpPasswordEnc: "x" } });
    await lead({ status: "OUTREACH", sent: { at: "2026-03-06T09:00:00Z", angle: "PROBLEM", accountId: acct.id } });
    for (const name of REPORT_NAMES) {
      const { filename, csv } = await buildReportCsv(name, RANGE);
      expect(filename).toContain(`vertixes-${name}-2026-03-01_to_2026-03-31`);
      expect(csv.startsWith("﻿")).toBe(true);
      expect(csv.split("\r\n").length).toBeGreaterThan(1);
      expect(csv).not.toMatch(/(^|,|\r\n)"?=HYPERLINK/);
    }
    const inbox = await buildReportCsv("performance-inbox", RANGE);
    expect(inbox.csv).toContain("'=HYPERLINK");
  });
});
