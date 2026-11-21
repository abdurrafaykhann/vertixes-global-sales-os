import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { describeDb, resetDb } from "@/test/db";
import { db } from "@/server/db";
import type { EmailMessage, EmailProvider } from "@/server/providers/email-provider";
import { addSuppression } from "../suppression";
import { evaluateGate, sendViaGate, SendBlockedError } from "../send-gate";
import { defaultRunnerDeps, runCampaignTick, type RunnerDeps } from "./runner";
import { approveStepTemplate, completeOutreachCampaign, createOutreachCampaign, launchOutreachCampaign, pauseOutreachCampaign, resumeOutreachCampaign, updateOutreachCampaign, CampaignValidationError } from "./service";
import { approveFollowUp, editFollowUp, ReviewError } from "./review";
import { setKillSwitch } from "./kill-switch";
import { previewAudience } from "./audience";
import type { CampaignInput } from "@/lib/validation/outreach-campaigns";

// A Tuesday inside a 09:00-17:00 UTC weekday window, and a Saturday outside it.
const IN_WINDOW = new Date("2026-03-10T10:00:00Z");
const SATURDAY = new Date("2026-03-14T10:00:00Z");
const DAY = 24 * 60 * 60 * 1000;

/** Records every message that actually reaches a "mailbox". */
class FakeProvider implements EmailProvider {
  readonly name = "fake";
  sent: EmailMessage[] = [];
  isConfigured() { return true; }
  async send(m: EmailMessage) { this.sent.push(m); return { messageId: `m${this.sent.length}` }; }
}

let seq = 0;
let userId: string;
let provider: FakeProvider;
const deps = (now: Date, over: Partial<RunnerDeps> = {}): RunnerDeps => ({
  ...defaultRunnerDeps,
  now: () => now,
  pickProvider: async () => ({ provider, accountId: null }),
  recordSend: async () => {},
  // Drafting is AI work; tests supply the text themselves.
  generateFollowUpDraft: async () => ({ subject: "Following up", body: "A quick note about your service.", citedCount: 1 }),
  ...over,
});

/** A lead with a researched opportunity, contact and (optionally) a sent first email. */
async function makeLead(opts: { name?: string; contactName?: string; email?: string | null; mx?: "MX_FOUND" | "NO_MX"; sentAt?: Date | null; leadStatus?: "NEW" | "MEETING" } = {}) {
  const n = ++seq;
  const company = await db.company.create({ data: { name: opts.name ?? `Acme ${n}`, domain: `acme${n}.example`, industry: "dentist" } });
  const email = opts.email === undefined ? `owner${n}@acme${n}.example` : opts.email;
  const contact = await db.contact.create({
    data: { companyId: company.id, name: opts.contactName ?? "Jo Bloggs", email, emailMxStatus: opts.mx ?? "MX_FOUND" },
  });
  const lead = await db.lead.create({ data: { companyId: company.id, status: opts.leadStatus ?? "NEW", leadScore: 80 } });
  const report = await db.researchReport.create({ data: { companyId: company.id, unknowns: [] } });
  const opportunity = await db.opportunity.create({
    data: {
      companyId: company.id, leadId: lead.id, researchReportId: report.id, businessFitScore: 1, problemSeverityScore: 1, solutionFitScore: 1,
      budgetPotentialScore: 1, evidenceConfidenceScore: 1, contactabilityScore: 1, totalScore: 50, tier: "HIGH", weightsSnapshot: {},
    },
  });
  return { company, contact, lead, opportunity, sentAt: opts.sentAt ?? null, email };
}

async function sentOutreach(campaignId: string, l: Awaited<ReturnType<typeof makeLead>>, sentAt: Date) {
  return db.outreach.create({
    data: {
      opportunityId: l.opportunity.id, leadId: l.lead.id, companyId: l.company.id, contactId: l.contact.id, campaignId,
      status: "SENT", subject: "Hello", body: "First email", citedFacts: ["x"], sentAt, approvedById: userId, approvedAt: sentAt,
    },
  });
}

const baseInput = (over: Partial<CampaignInput> = {}): CampaignInput => ({
  name: "Test campaign",
  audience: {},
  timezone: "UTC",
  sendDays: [1, 2, 3, 4, 5],
  windowStartHour: 9,
  windowEndHour: 17,
  dailyCap: 20,
  steps: [
    { stepIndex: 0, dayOffset: 0, approvalMode: "REVIEW_EACH" },
    { stepIndex: 1, dayOffset: 3, approvalMode: "PRE_APPROVED_TEMPLATE", subjectTemplate: "Quick follow-up for {{companyName}}", bodyTemplate: "Hi {{firstName}}, just checking you saw my note." },
    { stepIndex: 2, dayOffset: 7, approvalMode: "REVIEW_EACH" },
  ],
  ...over,
});

async function activeCampaign(over: Partial<CampaignInput> = {}) {
  const c = await createOutreachCampaign(baseInput(over), userId);
  // Launching needs an audience member; use a throwaway one that the tests ignore.
  await makeLead();
  for (const s of c.steps.filter((x) => x.approvalMode === "PRE_APPROVED_TEMPLATE")) await approveStepTemplate(c.id, s.stepIndex, userId);
  await launchOutreachCampaign(c.id, userId);
  return db.outreachCampaign.findUniqueOrThrow({ where: { id: c.id }, include: { steps: { orderBy: { stepIndex: "asc" } } } });
}

const followUps = (campaignId: string) => db.followUp.findMany({ where: { campaignId }, orderBy: { sequenceStep: "asc" } });

describeDb("outreach campaigns against real Postgres", () => {
  beforeAll(() => {
    process.env.COMPLIANCE_SENDER_NAME = "Vertixes Global";
    process.env.COMPLIANCE_POSTAL_ADDRESS = "25 Wharton Street\nHamington 68000\nEngland";
    process.env.AUTH_SECRET = process.env.AUTH_SECRET || "test-secret-test-secret-test-secret";
    process.env.APP_URL = "https://app.example.test";
  });
  beforeEach(async () => {
    await resetDb();
    provider = new FakeProvider();
    const u = await db.user.create({ data: { email: `reviewer${++seq}@example.test`, name: "Reviewer", passwordHash: "x" } });
    userId = u.id;
  });
  afterAll(async () => {
    await db.$disconnect();
  });

  // ───────────────────────────── building and launching ─────────────────────────────

  describe("launching", () => {
    it("refuses invalid sequences and windows with every problem listed", async () => {
      const bad = baseInput({ timezone: "Mars/Olympus", steps: [{ stepIndex: 0, dayOffset: 0, approvalMode: "PRE_APPROVED_TEMPLATE" }] });
      await expect(createOutreachCampaign(bad, userId)).rejects.toThrow(CampaignValidationError);
      await expect(createOutreachCampaign(bad, userId)).rejects.toThrow(/not a valid time zone[\s\S]*cannot be pre-approved|cannot be pre-approved[\s\S]*not a valid time zone/);
    });

    it("won't launch until every template's current wording is approved by a person", async () => {
      const c = await createOutreachCampaign(baseInput(), userId);
      await makeLead();
      await expect(launchOutreachCampaign(c.id, userId)).rejects.toThrow(/Approve the wording of step 1/);
      await approveStepTemplate(c.id, 1, userId);
      await expect(launchOutreachCampaign(c.id, userId)).resolves.toMatchObject({ status: "ACTIVE" });
    });

    it("won't launch with no one to email, or without a sender identity and postal address", async () => {
      const c = await createOutreachCampaign(baseInput(), userId);
      await approveStepTemplate(c.id, 1, userId);
      await expect(launchOutreachCampaign(c.id, userId)).rejects.toThrow(/No one in this audience/);
      await makeLead();
      const saved = process.env.COMPLIANCE_POSTAL_ADDRESS;
      delete process.env.COMPLIANCE_POSTAL_ADDRESS;
      await expect(launchOutreachCampaign(c.id, userId)).rejects.toThrow(/COMPLIANCE_SENDER_NAME and COMPLIANCE_POSTAL_ADDRESS/);
      process.env.COMPLIANCE_POSTAL_ADDRESS = saved;
    });

    it("editing a template's wording voids its approval; saving identical wording keeps it", async () => {
      const c = await createOutreachCampaign(baseInput(), userId);
      await approveStepTemplate(c.id, 1, userId);
      await makeLead();
      await launchOutreachCampaign(c.id, userId);
      await pauseOutreachCampaign(c.id, userId, "editing");

      await updateOutreachCampaign(c.id, baseInput({ name: "Renamed" }), userId); // same wording
      await expect(resumeOutreachCampaign(c.id, userId)).resolves.toMatchObject({ status: "ACTIVE" });

      await pauseOutreachCampaign(c.id, userId);
      const edited = baseInput();
      edited.steps[1] = { ...edited.steps[1], bodyTemplate: "Hi {{firstName}}, a different message entirely." };
      await updateOutreachCampaign(c.id, edited, userId);
      await expect(resumeOutreachCampaign(c.id, userId)).rejects.toThrow(/Approve the wording of step 1/);
    });

    it("an active campaign can't be edited", async () => {
      const c = await activeCampaign();
      await expect(updateOutreachCampaign(c.id, baseInput(), userId)).rejects.toThrow(/Pause the campaign/);
    });
  });

  // ───────────────────────────── the audience ─────────────────────────────

  describe("audience", () => {
    it("excludes, with a reason, anyone who must not be emailed", async () => {
      const ok = await makeLead({ name: "Good Co" });
      const noEmail = await makeLead({ name: "No Email Co", email: null });
      const dead = await makeLead({ name: "Dead Domain Co", mx: "NO_MX" });
      const suppressed = await makeLead({ name: "Suppressed Co" });
      await addSuppression({ email: suppressed.email!, reason: "MANUAL", source: "test", userId });
      const contacted = await makeLead({ name: "Contacted Co" });
      const camp = await db.outreachCampaign.create({ data: { name: "old", audience: {}, sendDays: [1], status: "ACTIVE" } });
      await sentOutreach(camp.id, contacted, new Date(Date.now() - 5 * DAY));
      const unresearched = await makeLead({ name: "Unresearched Co" });
      await db.opportunity.delete({ where: { id: unresearched.opportunity.id } });

      const p = await previewAudience({});
      const reasons = Object.fromEntries(p.excluded.map((e) => [e.companyName, e.reason]));
      expect(p.eligible.map((e) => e.companyName)).toEqual(["Good Co"]);
      expect(reasons).toMatchObject({
        "No Email Co": "NO_EMAIL", "Dead Domain Co": "EMAIL_UNDELIVERABLE", "Suppressed Co": "SUPPRESSED",
        "Contacted Co": "ALREADY_CONTACTED", "Unresearched Co": "NO_OPPORTUNITY",
      });
      void ok; void noEmail; void dead;
    });

    it("a company that unsubscribed is excluded", async () => {
      const l = await makeLead({ name: "Unsub Co" });
      const o = await db.outreach.create({ data: { opportunityId: l.opportunity.id, leadId: l.lead.id, companyId: l.company.id, status: "REJECTED", subject: "s", body: "b", citedFacts: [] } });
      const conv = await db.conversation.create({ data: { outreachId: o.id, leadId: l.lead.id, companyId: l.company.id } });
      await db.message.create({ data: { conversationId: conv.id, direction: "INBOUND", body: "stop", intent: "UNSUBSCRIBE" } });
      const p = await previewAudience({});
      expect(p.excluded.find((e) => e.companyName === "Unsub Co")?.reason).toBe("UNSUBSCRIBED");
    });
  });

  // ───────────────────────────── first emails ─────────────────────────────

  describe("first emails", () => {
    it("drafts into the review queue for eligible leads only, in small batches, and never sends", async () => {
      const c = await activeCampaign();
      const drafted: string[] = [];
      const generateFirstDraft: RunnerDeps["generateFirstDraft"] = async (oppId) => {
        const opp = await db.opportunity.findUniqueOrThrow({ where: { id: oppId } });
        drafted.push(oppId);
        return db.outreach.create({ data: { opportunityId: oppId, leadId: opp.leadId!, companyId: opp.companyId, status: "PENDING_APPROVAL", subject: "Hi", body: "Draft", citedFacts: ["f"] } });
      };
      for (let i = 0; i < 7; i++) await makeLead();

      const t1 = await runCampaignTick(deps(IN_WINDOW, { generateFirstDraft }));
      expect(t1.firstDraftsCreated).toBe(5); // DRAFTS_PER_TICK
      const t2 = await runCampaignTick(deps(IN_WINDOW, { generateFirstDraft }));
      expect(t2.firstDraftsCreated).toBe(3); // the rest (7 + the launch seed lead = 8 in total)
      expect(new Set(drafted).size).toBe(8);

      const rows = await db.outreach.findMany({ where: { campaignId: c.id } });
      expect(rows).toHaveLength(8);
      expect(rows.every((r) => r.status === "PENDING_APPROVAL" && r.approvedById === null)).toBe(true);
      expect(provider.sent).toHaveLength(0);
    });

    it("a draft that fails the quality gate is counted and retried later, not sent and not lost", async () => {
      await activeCampaign();
      const t = await runCampaignTick(deps(IN_WINDOW, { generateFirstDraft: async () => { throw new Error("quality gate said no"); } }));
      expect(t).toMatchObject({ firstDraftsCreated: 0, firstDraftFailures: 1 });
      expect(await db.outreach.count()).toBe(0);
    });

    it("an approved email waiting for the window is sent when it opens, and not before", async () => {
      const c = await activeCampaign();
      const l = await makeLead();
      const o = await db.outreach.create({
        data: { opportunityId: l.opportunity.id, leadId: l.lead.id, companyId: l.company.id, contactId: l.contact.id, campaignId: c.id, status: "APPROVED", subject: "s", body: "b", citedFacts: [], approvedById: userId, approvedAt: new Date() },
      });
      const calls: string[] = [];
      const sendQueuedFirstEmail = async (id: string) => { calls.push(id); };

      const closed = await runCampaignTick(deps(SATURDAY, { sendQueuedFirstEmail, generateFirstDraft: async () => { throw new Error("skip"); } }));
      expect(calls).toEqual([]);
      expect(closed.waiting).toBe(1);

      const open = await runCampaignTick(deps(IN_WINDOW, { sendQueuedFirstEmail, generateFirstDraft: async () => { throw new Error("skip"); } }));
      expect(calls).toEqual([o.id]);
      expect(open.queuedFirstEmailsSent).toBe(1);
    });
  });

  // ───────────────────────────── follow-ups ─────────────────────────────

  describe("follow-up scheduling", () => {
    it("schedules the campaign's own steps once, inside the sending window, and is idempotent", async () => {
      const c = await activeCampaign();
      const l = await makeLead();
      await sentOutreach(c.id, l, new Date("2026-03-10T10:00:00Z")); // Tue

      const nothing = { generateFirstDraft: async () => { throw new Error("skip"); } };
      const t1 = await runCampaignTick(deps(IN_WINDOW, nothing));
      expect(t1.followUpsScheduled).toBe(2);
      const t2 = await runCampaignTick(deps(IN_WINDOW, nothing));
      expect(t2.followUpsScheduled).toBe(0);

      const rows = await followUps(c.id);
      expect(rows.map((r) => [r.sequenceStep, r.dayOffset])).toEqual([[1, 3], [2, 7]]);
      expect(rows[0].scheduledFor).toEqual(new Date("2026-03-13T10:00:00Z")); // Fri, in window
      expect(rows[1].scheduledFor).toEqual(new Date("2026-03-17T10:00:00Z")); // Tue
    });

    it("a follow-up that would land on a weekend is moved to the next sending day", async () => {
      const c = await activeCampaign();
      const l = await makeLead();
      await sentOutreach(c.id, l, new Date("2026-03-12T10:00:00Z")); // Thu + 3d = Sunday
      await runCampaignTick(deps(IN_WINDOW, { generateFirstDraft: async () => { throw new Error("skip"); } }));
      expect((await followUps(c.id))[0].scheduledFor).toEqual(new Date("2026-03-16T09:00:00Z")); // Monday 09:00
    });

    it("the old global Day 3/7/14 sequence never touches campaign follow-ups", async () => {
      const c = await activeCampaign();
      const l = await makeLead();
      const o = await sentOutreach(c.id, l, new Date(Date.now() - 30 * DAY));
      const fu = await db.followUp.create({ data: { outreachId: o.id, campaignId: c.id, sequenceStep: 1, dayOffset: 3, scheduledFor: new Date(Date.now() - DAY), status: "SCHEDULED" } });
      process.env.FOLLOWUP_AUTOSEND_ENABLED = "true"; // even with unreviewed auto-send on...
      try {
        const { runDueFollowUps } = await import("../outreach");
        await runDueFollowUps();
      } finally {
        delete process.env.FOLLOWUP_AUTOSEND_ENABLED;
      }
      expect((await db.followUp.findUniqueOrThrow({ where: { id: fu.id } })).status).toBe("SCHEDULED"); // ...it is left alone
      expect(provider.sent).toHaveLength(0);
    });
  });

  describe("approval rules (no step sends without the approval its mode requires)", () => {
    /** One sent first email whose step-1 (template) and step-2 (review) follow-ups are both already due. */
    async function dueFollowUps() {
      const c = await activeCampaign();
      const l = await makeLead();
      await sentOutreach(c.id, l, new Date(IN_WINDOW.getTime() - 30 * DAY));
      const noFirst = { generateFirstDraft: async () => { throw new Error("skip"); } };
      await runCampaignTick(deps(IN_WINDOW, noFirst)); // schedule + draft the review one
      return { c, l, noFirst };
    }

    it("REVIEW_EACH: drafted ahead into the queue, NOT sent until a person approves that text", async () => {
      const { c, noFirst } = await dueFollowUps();
      const [, review] = await followUps(c.id);
      expect(review).toMatchObject({ sequenceStep: 2, reviewStatus: "PENDING_REVIEW" });
      const t = await runCampaignTick(deps(IN_WINDOW, noFirst));
      expect(t.awaitingReview).toBeGreaterThanOrEqual(1);
      expect(provider.sent.some((m) => m.subject === "Following up")).toBe(false);

      await approveFollowUp(review.id, userId);
      const t2 = await runCampaignTick(deps(IN_WINDOW, noFirst));
      expect(t2.followUpsSent).toBeGreaterThanOrEqual(1);
      const sent = provider.sent.find((m) => m.subject === "Following up")!;
      expect(sent.body).toContain("A quick note about your service.");
      expect(sent.body).toContain("25 Wharton Street"); // compliance footer injected by the gate
      expect(sent.headers?.["List-Unsubscribe"]).toBeDefined();
      expect((await db.followUp.findUniqueOrThrow({ where: { id: review.id } })).status).toBe("SENT");
    });

    it("editing an approved follow-up withdraws the approval", async () => {
      const { c, noFirst } = await dueFollowUps();
      const review = (await followUps(c.id))[1];
      await approveFollowUp(review.id, userId);
      await editFollowUp(review.id, { subject: "Edited", body: "Different text, so it needs a fresh look." }, userId);
      const after = await db.followUp.findUniqueOrThrow({ where: { id: review.id } });
      expect(after).toMatchObject({ reviewStatus: "PENDING_REVIEW", approvedById: null });
      await runCampaignTick(deps(IN_WINDOW, noFirst));
      expect(provider.sent.some((m) => m.subject === "Edited")).toBe(false);
    });

    it("review rejects placeholders in the text", async () => {
      const { c } = await dueFollowUps();
      const review = (await followUps(c.id))[1];
      await expect(editFollowUp(review.id, { subject: "Hi", body: "Regards, [Your Name]" }, userId)).rejects.toThrow(ReviewError);
    });

    it("PRE_APPROVED_TEMPLATE: sends the approved wording with real values filled in, nothing else", async () => {
      const { noFirst, l } = await dueFollowUps();
      await runCampaignTick(deps(IN_WINDOW, noFirst));
      const msg = provider.sent.find((m) => m.subject.startsWith("Quick follow-up"))!;
      expect(msg.subject).toBe(`Quick follow-up for ${l.company.name}`);
      expect(msg.body).toContain("Hi Jo, just checking you saw my note.");
    });

    it("PRE_APPROVED_TEMPLATE: a missing value stops the message instead of guessing a name", async () => {
      const c = await activeCampaign();
      const l = await makeLead({ contactName: "General Contact" });
      await sentOutreach(c.id, l, new Date(IN_WINDOW.getTime() - 30 * DAY));
      await runCampaignTick(deps(IN_WINDOW, { generateFirstDraft: async () => { throw new Error("skip"); } }));
      const step1 = (await followUps(c.id)).find((f) => f.sequenceStep === 1)!;
      expect(step1.status).toBe("STOPPED");
      expect(step1.stoppedReason).toContain("{{firstName}}");
      expect(provider.sent.some((m) => m.subject.startsWith("Quick follow-up"))).toBe(false);
    });

    it("PRE_APPROVED_TEMPLATE: if the wording stops matching what was approved, nothing is sent", async () => {
      const c = await activeCampaign();
      await sentOutreach(c.id, await makeLead(), new Date(IN_WINDOW.getTime() - 30 * DAY));
      // The wording changes (through any path, even straight in the database) BEFORE the follow-up goes out.
      await db.sequenceStep.updateMany({ where: { campaignId: c.id, stepIndex: 1 }, data: { bodyTemplate: "Changed behind the scenes {{firstName}}" } });
      const t = await runCampaignTick(deps(IN_WINDOW, { generateFirstDraft: async () => { throw new Error("skip"); } }));
      expect(t.templateNotApproved).toBeGreaterThanOrEqual(1);
      expect(provider.sent.some((m) => m.subject.startsWith("Quick follow-up"))).toBe(false);
      expect((await followUps(c.id)).find((f) => f.sequenceStep === 1)?.status).toBe("SCHEDULED");
    });
  });

  describe("stop rules", () => {
    async function oneDue(over: Parameters<typeof makeLead>[0] = {}) {
      const c = await activeCampaign();
      const l = await makeLead(over);
      const o = await sentOutreach(c.id, l, new Date(IN_WINDOW.getTime() - 30 * DAY));
      const noFirst = { generateFirstDraft: async () => { throw new Error("skip"); } };
      return { c, l, o, noFirst };
    }
    const stoppedReasons = async (id: string) => (await followUps(id)).map((f) => f.stoppedReason ?? "");

    it("a reply stops every further follow-up", async () => {
      const { c, o, l, noFirst } = await oneDue();
      const conv = await db.conversation.create({ data: { outreachId: o.id, leadId: l.lead.id, companyId: l.company.id } });
      await db.message.create({ data: { conversationId: conv.id, direction: "INBOUND", body: "Thanks, tell me more" } });
      await runCampaignTick(deps(IN_WINDOW, noFirst));
      expect((await followUps(c.id)).every((f) => f.status === "STOPPED")).toBe(true);
      expect((await stoppedReasons(c.id)).join(" ")).toContain("replied");
      expect(provider.sent).toHaveLength(0);
    });

    it("an unsubscribe stops them", async () => {
      const { c, o, l, noFirst } = await oneDue();
      const conv = await db.conversation.create({ data: { outreachId: o.id, leadId: l.lead.id, companyId: l.company.id } });
      await db.message.create({ data: { conversationId: conv.id, direction: "INBOUND", body: "remove me", intent: "UNSUBSCRIBE" } });
      await runCampaignTick(deps(IN_WINDOW, noFirst));
      expect(provider.sent).toHaveLength(0);
      expect((await followUps(c.id)).every((f) => f.status === "STOPPED")).toBe(true);
    });

    it("a lead that moved on (meeting booked) stops them", async () => {
      const { c, noFirst } = await oneDue({ leadStatus: "MEETING" });
      await runCampaignTick(deps(IN_WINDOW, noFirst));
      expect(provider.sent).toHaveLength(0);
      expect((await followUps(c.id)).every((f) => f.status === "STOPPED")).toBe(true);
    });

    it("a suppressed address stops them even though a person approved them", async () => {
      const { c, l, noFirst } = await oneDue();
      await runCampaignTick(deps(IN_WINDOW, noFirst)); // schedule + draft
      const review = (await followUps(c.id))[1];
      await approveFollowUp(review.id, userId);
      await addSuppression({ email: l.email!, reason: "MANUAL", source: "test", userId });
      await runCampaignTick(deps(IN_WINDOW, noFirst));
      // (The pre-approved step-1 template went out in the first tick, before the suppression existed.)
      // The approved step-2 follow-up must NOT go out: the suppression outranks the approval.
      expect(provider.sent.some((m) => m.subject === "Following up")).toBe(false);
      const step2 = (await followUps(c.id)).find((f) => f.sequenceStep === 2)!;
      expect(step2.status).toBe("STOPPED");
      expect(step2.stoppedReason).toMatch(/do-not-contact/);
    });
  });

  // ─────────────────────── windows, caps, pause and the kill switch ───────────────────────

  describe("controls", () => {
    async function readyToSend(n = 1) {
      const c = await activeCampaign({ steps: [{ stepIndex: 0, dayOffset: 0, approvalMode: "REVIEW_EACH" }, { stepIndex: 1, dayOffset: 3, approvalMode: "REVIEW_EACH" }] });
      const noFirst = { generateFirstDraft: async () => { throw new Error("skip"); } };
      for (let i = 0; i < n; i++) {
        const l = await makeLead();
        await sentOutreach(c.id, l, new Date(IN_WINDOW.getTime() - 30 * DAY));
      }
      await runCampaignTick(deps(IN_WINDOW, noFirst));
      for (const f of await followUps(c.id)) await approveFollowUp(f.id, userId);
      return { c, noFirst };
    }

    it("outside the sending window nothing goes; the follow-up stays scheduled and goes when it opens", async () => {
      const { c, noFirst } = await readyToSend();
      const closed = await runCampaignTick(deps(SATURDAY, noFirst));
      expect(provider.sent).toHaveLength(0);
      expect(closed.waiting).toBe(1);
      expect((await followUps(c.id))[0].status).toBe("SCHEDULED");

      await runCampaignTick(deps(IN_WINDOW, noFirst));
      expect(provider.sent).toHaveLength(1);
    });

    it("the daily cap holds: with a cap of 1 and two due, exactly one goes today and the other waits", async () => {
      const c0 = await activeCampaign({ dailyCap: 1, steps: [{ stepIndex: 0, dayOffset: 0, approvalMode: "REVIEW_EACH" }, { stepIndex: 1, dayOffset: 3, approvalMode: "REVIEW_EACH" }] });
      const noFirst = { generateFirstDraft: async () => { throw new Error("skip"); } };
      for (let i = 0; i < 2; i++) await sentOutreach(c0.id, await makeLead(), new Date(IN_WINDOW.getTime() - 30 * DAY));
      await runCampaignTick(deps(IN_WINDOW, noFirst));
      for (const f of await followUps(c0.id)) await approveFollowUp(f.id, userId);

      const t = await runCampaignTick(deps(IN_WINDOW, noFirst));
      expect(provider.sent).toHaveLength(1);
      expect(t.followUpsSent).toBe(1);
      expect(t.waiting).toBeGreaterThanOrEqual(1);

      // Tomorrow the cap has reset.
      await runCampaignTick(deps(new Date(IN_WINDOW.getTime() + DAY), noFirst));
      expect(provider.sent).toHaveLength(2);
    });

    it("the kill switch stops everything at once, drafting included, and sending resumes when it is lifted", async () => {
      const { noFirst } = await readyToSend();
      await setKillSwitch(true, userId, "testing");
      const t = await runCampaignTick(deps(IN_WINDOW, noFirst));
      expect(t.killSwitch).toBe(true);
      expect(provider.sent).toHaveLength(0);
      await setKillSwitch(false, userId);
      await runCampaignTick(deps(IN_WINDOW, noFirst));
      expect(provider.sent).toHaveLength(1);
    });

    it("a paused campaign sends nothing, and the gate itself refuses it, whoever asks", async () => {
      const { c, noFirst } = await readyToSend();
      await pauseOutreachCampaign(c.id, userId, "pausing");
      await runCampaignTick(deps(IN_WINDOW, noFirst));
      expect(provider.sent).toHaveLength(0);

      const contact = await db.contact.findFirstOrThrow({});
      const req = { kind: "FOLLOWUP" as const, to: contact.email!, companyId: contact.companyId, approvedByUserId: userId, campaignId: c.id, now: IN_WINDOW };
      expect(await evaluateGate(req)).toMatchObject({ allowed: false, code: "CAMPAIGN_NOT_ACTIVE" });
      await expect(sendViaGate({ ...req, provider, message: { to: contact.email!, subject: "s", body: "b" } })).rejects.toThrow(SendBlockedError);
      expect(provider.sent).toHaveLength(0);
    });

    it("ending a campaign stops everything still scheduled", async () => {
      const { c } = await readyToSend();
      await completeOutreachCampaign(c.id, userId);
      expect((await followUps(c.id)).every((f) => f.status === "STOPPED")).toBe(true);
    });

    it("two overlapping ticks send an approved follow-up exactly once", async () => {
      const { noFirst } = await readyToSend();
      await Promise.all([runCampaignTick(deps(IN_WINDOW, noFirst)), runCampaignTick(deps(IN_WINDOW, noFirst)), runCampaignTick(deps(IN_WINDOW, noFirst))]);
      expect(provider.sent).toHaveLength(1);
    });
  });

  describe("audit trail", () => {
    it("a send records who approved it, the campaign, the step and the mode", async () => {
      const c = await activeCampaign();
      const l = await makeLead();
      await sentOutreach(c.id, l, new Date(IN_WINDOW.getTime() - 30 * DAY));
      await runCampaignTick(deps(IN_WINDOW, { generateFirstDraft: async () => { throw new Error("skip"); } }));
      const log = await db.auditLog.findFirstOrThrow({ where: { action: "outreach_campaign.followup_send" } });
      expect(log.userId).toBe(userId);
      expect(JSON.stringify(log.after)).toContain("PRE_APPROVED_TEMPLATE");
      expect(await db.auditLog.count({ where: { action: "outreach_campaign.launch" } })).toBe(1);
      expect(await db.auditLog.count({ where: { action: "outreach_campaign.approve_template" } })).toBe(1);
    });
  });
});
