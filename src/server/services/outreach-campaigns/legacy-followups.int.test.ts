import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { describeDb, resetDb } from "@/test/db";
import { db } from "@/server/db";
import type { EmailMessage, EmailProvider } from "@/server/providers/email-provider";
import { defaultRunnerDeps, runLegacyFollowUpTick, type RunnerDeps } from "./runner";
import { approveFollowUp, retryFollowUp } from "./review";
import { setKillSwitch } from "./kill-switch";
import { setDefaultSendWindow } from "./default-window";
import { BACKOFF_MS, MAX_ATTEMPTS } from "./retry-policy";

// Tuesday inside the default window (UTC Mon-Fri 09-17) and a Saturday outside it.
const TUE = new Date("2026-03-10T10:00:00Z");
const SAT = new Date("2026-03-14T10:00:00Z");
const DAY = 24 * 60 * 60 * 1000;

class FakeProvider implements EmailProvider {
  readonly name = "fake";
  sent: EmailMessage[] = [];
  failures: Error[] = [];
  isConfigured() { return true; }
  async send(m: EmailMessage) {
    const f = this.failures.shift();
    if (f) throw f;
    this.sent.push(m);
    return { messageId: `<sent-${this.sent.length}@fake.example>` };
  }
}

let provider: FakeProvider;
let userId: string;
let seq = 0;
let pickError: Error | null = null;

const deps = (now: Date): RunnerDeps => ({
  ...defaultRunnerDeps,
  now: () => now,
  pickProvider: async () => {
    if (pickError) throw pickError;
    return { provider, accountId: null };
  },
  recordSend: async () => {},
  generateFollowUpDraft: async () => ({ subject: "Following up", body: "A short idea about your service.", citedCount: 1 }),
});

/** A sent first email (no campaign) with one follow-up already due. */
async function dueFollowUp(opts: { leadStatus?: "OUTREACH" | "MEETING"; outreachStatus?: "SENT" | "PENDING_APPROVAL"; scheduledFor?: Date } = {}) {
  const n = ++seq;
  const company = await db.company.create({ data: { name: `Acme ${n}`, domain: `acme${n}.example` } });
  const contact = await db.contact.create({ data: { companyId: company.id, name: "Jo Bloggs", email: `jo${n}@acme${n}.example` } });
  const lead = await db.lead.create({ data: { companyId: company.id, status: opts.leadStatus ?? "OUTREACH" } });
  const report = await db.researchReport.create({ data: { companyId: company.id, unknowns: [] } });
  const opp = await db.opportunity.create({
    data: { companyId: company.id, leadId: lead.id, researchReportId: report.id, businessFitScore: 1, problemSeverityScore: 1, solutionFitScore: 1, budgetPotentialScore: 1, evidenceConfidenceScore: 1, contactabilityScore: 1, totalScore: 50, tier: "HIGH", weightsSnapshot: {} },
  });
  const outreach = await db.outreach.create({
    data: { opportunityId: opp.id, leadId: lead.id, companyId: company.id, contactId: contact.id, status: opts.outreachStatus ?? "SENT", subject: "Hello", body: "Hi", citedFacts: ["x"], sentAt: new Date(TUE.getTime() - 5 * DAY), approvedById: userId },
  });
  const fu = await db.followUp.create({ data: { outreachId: outreach.id, sequenceStep: 1, dayOffset: 3, scheduledFor: opts.scheduledFor ?? new Date(TUE.getTime() - 2 * DAY), status: "SCHEDULED" } });
  return { company, contact, lead, outreach, fu };
}

/** Draft it into the review queue (one tick), then a person approves. */
async function approved(fuId: string) {
  await runLegacyFollowUpTick(deps(TUE)); // drafts into review; nothing is approved so nothing is sent
  await approveFollowUp(fuId, userId);
}
const reload = (id: string) => db.followUp.findUniqueOrThrow({ where: { id } });

describeDb("global follow-ups: reviewed, windowed, stoppable, retried", () => {
  beforeAll(() => {
    Object.assign(process.env, { COMPLIANCE_SENDER_NAME: "Vertixes Global", COMPLIANCE_POSTAL_ADDRESS: "25 Wharton Street\nHamington 68000\nEngland", APP_URL: "https://app.example.test", AUTH_SECRET: "test-secret-test-secret-test-secret" });
  });
  beforeEach(async () => {
    await resetDb();
    provider = new FakeProvider();
    pickError = null;
    userId = (await db.user.create({ data: { email: "reviewer@example.test", name: "Reviewer", passwordHash: "x" } })).id;
  });
  afterAll(async () => {
    await db.$disconnect();
  });

  describe("review is required", () => {
    it("drafts ahead into the review queue and does NOT send until a person approves that text", async () => {
      const { fu } = await dueFollowUp();
      const t1 = await runLegacyFollowUpTick(deps(TUE));
      expect(t1).toMatchObject({ followUpsDrafted: 1, followUpsSent: 0, awaitingReview: 1 });
      expect(await reload(fu.id)).toMatchObject({ reviewStatus: "PENDING_REVIEW", status: "SCHEDULED", subject: "Following up" });
      expect(provider.sent).toHaveLength(0);

      await approveFollowUp(fu.id, userId);
      const t2 = await runLegacyFollowUpTick(deps(TUE));
      expect(t2.followUpsSent).toBe(1);
      expect(provider.sent).toHaveLength(1);
      expect(provider.sent[0].body).toContain("25 Wharton Street"); // footer added by the gate
      expect(provider.sent[0].headers?.["List-Unsubscribe"]).toBeDefined();
      const done = await reload(fu.id);
      expect(done.status).toBe("SENT");
      expect(done.sentMessageId).toBe("sent-1@fake.example"); // recorded, so replies thread
      const audit = await db.auditLog.findFirstOrThrow({ where: { action: "followup.send" } });
      expect(audit.userId).toBe(userId);
    });

    it("a drafted follow-up with text but no approval is never sent, however it got there", async () => {
      const { fu } = await dueFollowUp();
      await db.followUp.update({ where: { id: fu.id }, data: { subject: "Sneaky", body: "Hand-inserted text", reviewStatus: "NOT_REQUIRED" } });
      const t = await runLegacyFollowUpTick(deps(TUE));
      expect(t.followUpsSent).toBe(0);
      expect(provider.sent).toHaveLength(0);
    });

    it("an 'approved' status with no approver on record is not enough", async () => {
      const { fu } = await dueFollowUp();
      await db.followUp.update({ where: { id: fu.id }, data: { subject: "s", body: "b", reviewStatus: "APPROVED", approvedById: null } });
      await runLegacyFollowUpTick(deps(TUE));
      expect(provider.sent).toHaveLength(0);
    });

    it("editing an approved draft withdraws the approval", async () => {
      const { fu } = await dueFollowUp();
      await approved(fu.id);
      const { editFollowUp } = await import("./review");
      await editFollowUp(fu.id, { subject: "Changed", body: "Different words that need a fresh look." }, userId);
      await runLegacyFollowUpTick(deps(TUE));
      expect(provider.sent).toHaveLength(0);
    });
  });

  describe("sending window and kill switch", () => {
    it("outside the default window nothing goes, then it goes when the window is open", async () => {
      const { fu } = await dueFollowUp();
      await approved(fu.id);
      const closed = await runLegacyFollowUpTick(deps(SAT));
      expect(closed).toMatchObject({ followUpsSent: 0, waiting: 1 });
      expect((await reload(fu.id)).status).toBe("SCHEDULED");
      await runLegacyFollowUpTick(deps(TUE));
      expect(provider.sent).toHaveLength(1);
    });

    it("the default window is configurable", async () => {
      const { fu } = await dueFollowUp();
      await approved(fu.id);
      await setDefaultSendWindow({ timezone: "UTC", days: [0, 1, 2, 3, 4, 5, 6], startHour: 0, endHour: 24 }, userId);
      await runLegacyFollowUpTick(deps(SAT)); // Saturday is now fine
      expect(provider.sent).toHaveLength(1);
    });

    it("the kill switch stops drafting and sending", async () => {
      const { fu } = await dueFollowUp();
      await approved(fu.id);
      await setKillSwitch(true, userId);
      const t = await runLegacyFollowUpTick(deps(TUE));
      expect(t.killSwitch).toBe(true);
      expect(provider.sent).toHaveLength(0);
      await setKillSwitch(false, userId);
      await runLegacyFollowUpTick(deps(TUE));
      expect(provider.sent).toHaveLength(1);
    });
  });

  describe("stop rules: an approved, due follow-up is still stopped when...", () => {
    const stopCases: [string, (c: Awaited<ReturnType<typeof dueFollowUp>>) => Promise<void>, RegExp][] = [
      ["they replied", async (c) => {
        const conv = await db.conversation.create({ data: { outreachId: c.outreach.id, leadId: c.lead.id, companyId: c.company.id } });
        await db.message.create({ data: { conversationId: conv.id, direction: "INBOUND", body: "Thanks" } });
      }, /replied/],
      ["they unsubscribed", async (c) => {
        const conv = await db.conversation.create({ data: { outreachId: c.outreach.id, leadId: c.lead.id, companyId: c.company.id } });
        await db.message.create({ data: { conversationId: conv.id, direction: "INBOUND", body: "stop", intent: "UNSUBSCRIBE" } });
      }, /unsubscribed|replied/],
      ["the first email bounced", async (c) => { await db.outreach.update({ where: { id: c.outreach.id }, data: { bouncedAt: new Date() } }); }, /bounced/],
      ["a meeting is booked", async (c) => { await db.meeting.create({ data: { leadId: c.lead.id, title: "Intro call", status: "SCHEDULED", source: "MANUAL" } }); }, /meeting/],
      ["the lead moved on", async (c) => { await db.lead.update({ where: { id: c.lead.id }, data: { status: "MEETING" } }); }, /moved on/],
      ["the address is suppressed", async (c) => { await db.suppressionEntry.create({ data: { email: c.contact.email!, reason: "MANUAL", source: "test" } }); }, /do-not-contact/],
    ];
    it.each(stopCases)("%s", async (_name, setup, reason) => {
      const c = await dueFollowUp();
      await approved(c.fu.id);
      await setup(c);
      const t = await runLegacyFollowUpTick(deps(TUE));
      expect(t.followUpsSent).toBe(0);
      expect(provider.sent).toHaveLength(0);
      const after = await reload(c.fu.id);
      expect(after.status).toBe("STOPPED");
      expect(after.stoppedReason).toMatch(reason);
    });

    it("the first email never having gone out stops it", async () => {
      const c = await dueFollowUp({ outreachStatus: "PENDING_APPROVAL" });
      await db.followUp.update({ where: { id: c.fu.id }, data: { subject: "s", body: "b", reviewStatus: "APPROVED", approvedById: userId } });
      await runLegacyFollowUpTick(deps(TUE));
      expect((await reload(c.fu.id)).status).toBe("STOPPED");
      expect(provider.sent).toHaveLength(0);
    });
  });

  describe("retries", () => {
    const net = () => Object.assign(new Error("connect ETIMEDOUT"), { code: "ETIMEDOUT" });

    it("a transient failure reschedules with backoff, then succeeds on a later run", async () => {
      const { fu } = await dueFollowUp();
      await approved(fu.id);
      provider.failures = [net()];
      const t1 = await runLegacyFollowUpTick(deps(TUE));
      expect(t1).toMatchObject({ retried: 1, followUpsSent: 0 });
      const after1 = await reload(fu.id);
      expect(after1).toMatchObject({ status: "SCHEDULED", attempts: 1 });
      expect(after1.lastError).toContain("ETIMEDOUT");
      expect(after1.scheduledFor).toEqual(new Date(TUE.getTime() + BACKOFF_MS[0]));

      // Too early: not touched.
      await runLegacyFollowUpTick(deps(new Date(TUE.getTime() + 60_000)));
      expect(provider.sent).toHaveLength(0);
      // After the backoff: delivered, and the error is cleared.
      await runLegacyFollowUpTick(deps(new Date(TUE.getTime() + BACKOFF_MS[0] + 60_000)));
      expect(provider.sent).toHaveLength(1);
      expect(await reload(fu.id)).toMatchObject({ status: "SENT", lastError: null });
    });

    it("gives up after the maximum attempts and says why", async () => {
      const { fu } = await dueFollowUp();
      await approved(fu.id);
      // Open all day so the stepped clock below can't land outside the sending window.
      await setDefaultSendWindow({ timezone: "UTC", days: [0, 1, 2, 3, 4, 5, 6], startHour: 0, endHour: 24 }, userId);
      provider.failures = Array.from({ length: MAX_ATTEMPTS }, net);
      let now = TUE;
      for (let i = 0; i < MAX_ATTEMPTS; i++) {
        await runLegacyFollowUpTick(deps(now));
        now = new Date(now.getTime() + BACKOFF_MS[BACKOFF_MS.length - 1] + 60_000);
      }
      const after = await reload(fu.id);
      expect(after).toMatchObject({ status: "FAILED", attempts: MAX_ATTEMPTS });
      expect(after.stoppedReason).toContain(`Failed after ${MAX_ATTEMPTS} attempts`);
      expect(provider.sent).toHaveLength(0);
    });

    it("a permanent refusal fails at once, without retrying", async () => {
      const { fu } = await dueFollowUp();
      await approved(fu.id);
      provider.failures = [Object.assign(new Error("550 mailbox unavailable"), { responseCode: 550 })];
      const t = await runLegacyFollowUpTick(deps(TUE));
      expect(t).toMatchObject({ failed: 1, retried: 0 });
      expect(await reload(fu.id)).toMatchObject({ status: "FAILED", attempts: 1 });
    });

    it("no inbox available is waiting, not failing, and costs no attempt", async () => {
      const { fu } = await dueFollowUp();
      await approved(fu.id);
      pickError = Object.assign(new Error("Every configured inbox has reached its daily send limit"), { name: "EmailAccountsExhaustedError" });
      const t = await runLegacyFollowUpTick(deps(TUE));
      expect(t).toMatchObject({ waiting: 1, failed: 0 });
      expect(await reload(fu.id)).toMatchObject({ status: "SCHEDULED", attempts: 0 });
      pickError = null;
      await runLegacyFollowUpTick(deps(TUE));
      expect(provider.sent).toHaveLength(1);
    });

    it("a failed follow-up can be put back in the queue by a person and then sends", async () => {
      const { fu } = await dueFollowUp();
      await approved(fu.id);
      provider.failures = [Object.assign(new Error("550 no"), { responseCode: 550 })];
      await runLegacyFollowUpTick(deps(TUE));
      expect((await reload(fu.id)).status).toBe("FAILED");
      await expect(retryFollowUp(fu.id, userId)).resolves.toMatchObject({ status: "SCHEDULED", attempts: 0 });
      // Retry is due "now" on the real clock; run just after it, in an all-day window.
      await setDefaultSendWindow({ timezone: "UTC", days: [0, 1, 2, 3, 4, 5, 6], startHour: 0, endHour: 24 }, userId);
      await runLegacyFollowUpTick(deps(new Date(Date.now() + 60_000)));
      expect(provider.sent).toHaveLength(1);
      await expect(retryFollowUp(fu.id, userId)).rejects.toThrow(/Only a failed follow-up/);
    });
  });

  describe("scheduler safety", () => {
    it("overlapping runs send an approved follow-up exactly once", async () => {
      const { fu } = await dueFollowUp();
      await approved(fu.id);
      await Promise.all([runLegacyFollowUpTick(deps(TUE)), runLegacyFollowUpTick(deps(TUE)), runLegacyFollowUpTick(deps(TUE))]);
      expect(provider.sent).toHaveLength(1);
      expect((await reload(fu.id)).status).toBe("SENT");
    });

    it("a second run after sending does nothing", async () => {
      const { fu } = await dueFollowUp();
      await approved(fu.id);
      await runLegacyFollowUpTick(deps(TUE));
      const again = await runLegacyFollowUpTick(deps(TUE));
      expect(again.followUpsSent).toBe(0);
      expect(provider.sent).toHaveLength(1);
    });

    it("follow-ups not due yet are left alone", async () => {
      const { fu } = await dueFollowUp({ scheduledFor: new Date(TUE.getTime() + 10 * DAY) });
      const t = await runLegacyFollowUpTick(deps(TUE));
      expect(t).toMatchObject({ followUpsDrafted: 0, followUpsSent: 0 });
      expect((await reload(fu.id)).reviewStatus).toBe("NOT_REQUIRED");
    });
  });
});
