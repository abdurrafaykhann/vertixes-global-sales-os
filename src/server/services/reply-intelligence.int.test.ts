import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { describeDb, resetDb } from "@/test/db";
import { startSmtpSink } from "@/test/smtp-sink";
import { db } from "@/server/db";
import { approveAndSendResponse, processHumanReply, rejectResponse, type ReplyDeps } from "./conversations";
import { getFeedbackSummary } from "./reply-feedback";

let userId: string;

const deps = (intent: Parameters<ReplyDeps["classify"]> extends never ? never : "INTERESTED" | "REFERRAL" | "REQUEST_MEETING" | "NOT_INTERESTED" | "QUESTION", confidence = 90): ReplyDeps => ({
  classify: async () => ({ intent, sentiment: "NEUTRAL", confidence, reasoning: "test" }),
  draft: async () => "Thanks for your reply. Happy to help with that.",
});

async function sentOutreach() {
  const company = await db.company.create({ data: { name: "Ely Dental", domain: "ely-dental.example" } });
  const contact = await db.contact.create({ data: { companyId: company.id, name: "Jo Bloggs", email: "jo@ely-dental.example" } });
  const lead = await db.lead.create({ data: { companyId: company.id, status: "OUTREACH" } });
  const report = await db.researchReport.create({ data: { companyId: company.id, unknowns: [] } });
  const opp = await db.opportunity.create({
    data: { companyId: company.id, leadId: lead.id, researchReportId: report.id, businessFitScore: 1, problemSeverityScore: 1, solutionFitScore: 1, budgetPotentialScore: 1, evidenceConfidenceScore: 1, contactabilityScore: 1, totalScore: 50, tier: "HIGH", weightsSnapshot: {} },
  });
  const outreach = await db.outreach.create({
    data: { opportunityId: opp.id, leadId: lead.id, companyId: company.id, contactId: contact.id, status: "SENT", subject: "Hello", body: "Hi", citedFacts: ["x"], sentAt: new Date(), approvedById: userId },
  });
  await db.followUp.create({ data: { outreachId: outreach.id, sequenceStep: 1, dayOffset: 3, scheduledFor: new Date(Date.now() + 86400000), status: "SCHEDULED" } });
  return { company, contact, lead, outreach };
}

let n = 0;
const reply = (outreachId: string, body: string, from = "jo@ely-dental.example") => ({
  rawMessageId: `<m${++n}@x.example>`, fromEmail: from, subject: "Re: Hello", body, receivedAt: new Date("2026-11-21T10:00:00Z"), outreachId,
});

describeDb("reply intelligence against real Postgres", () => {
  beforeEach(async () => {
    await resetDb();
    userId = (await db.user.create({ data: { email: "reviewer@example.test", name: "Reviewer", passwordHash: "x" } })).id;
  });
  afterAll(async () => {
    await db.$disconnect();
  });

  describe("requests to stop are always honoured", () => {
    it("wording that asks to stop wins even when the classifier calls it INTERESTED", async () => {
      const { outreach, lead } = await sentOutreach();
      const out = await processHumanReply(reply(outreach.id, "Please remove me from your list."), deps("INTERESTED"));
      expect(out).toMatchObject({ status: "processed" });

      const msg = await db.message.findFirstOrThrow({ where: { direction: "INBOUND" } });
      expect(msg).toMatchObject({ intent: "UNSUBSCRIBE", recommendedResponse: null }); // never answered
      expect((await db.conversation.findFirstOrThrow()).status).toBe("UNSUBSCRIBED");
      const sup = await db.suppressionEntry.findFirstOrThrow();
      expect(sup).toMatchObject({ email: "jo@ely-dental.example", reason: "UNSUBSCRIBED", source: "reply-wording" });
      expect((await db.followUp.findMany()).every((f) => f.status === "STOPPED")).toBe(true);
      expect((await db.lead.findUniqueOrThrow({ where: { id: lead.id } })).status).toBe("REPLIED");
    });

    it("a legal threat that comes with a request to stop is honoured AND shown to a person, without reopening the conversation", async () => {
      const { outreach } = await sentOutreach();
      const out = await processHumanReply(reply(outreach.id, "Cease and desist. Do not contact us again."), deps("NOT_INTERESTED"));
      expect(out).toMatchObject({ status: "processed", escalated: true });
      const conv = await db.conversation.findFirstOrThrow();
      expect(conv.status).toBe("UNSUBSCRIBED"); // still stopped
      expect(conv.escalationReason).toContain("cease and desist");
      expect(await db.suppressionEntry.count()).toBe(1);
    });
  });

  describe("escalation", () => {
    it("a pricing question reaches a person even when the classifier is confident it is just interest", async () => {
      const { outreach } = await sentOutreach();
      const out = await processHumanReply(reply(outreach.id, "Sounds good. What does it cost?"), deps("INTERESTED"));
      expect(out).toMatchObject({ escalated: true });
      expect(await db.conversation.findFirstOrThrow()).toMatchObject({ status: "ESCALATED", escalationReason: "Pricing question — requires human judgment." });
    });

    it("the word 'issue' no longer sends a reply to legal escalation", async () => {
      const { outreach } = await sentOutreach();
      const out = await processHumanReply(reply(outreach.id, "We've had no issue with our current system, but tell me more."), deps("INTERESTED"));
      expect(out).toMatchObject({ escalated: false });
      expect((await db.conversation.findFirstOrThrow()).status).toBe("ACTIVE");
    });

    it("pricing that only appears in the quoted original does not escalate", async () => {
      const { outreach } = await sentOutreach();
      const out = await processHumanReply(reply(outreach.id, "Thanks, sounds interesting.\n\nOn Fri, 20 Nov 2026, Vertixes wrote:\n> We can talk pricing anytime"), deps("INTERESTED"));
      expect(out).toMatchObject({ escalated: false });
    });
  });

  describe("referrals", () => {
    it("adds the referred person as an unverified contact, with who referred them, and sends nothing", async () => {
      const { outreach, company } = await sentOutreach();
      await processHumanReply(reply(outreach.id, "I'm not the right person. Please speak to Priya Nair <priya@ely-dental.example>."), deps("REFERRAL"));
      const contacts = await db.contact.findMany({ where: { companyId: company.id }, orderBy: { createdAt: "asc" } });
      expect(contacts.map((c) => c.name)).toEqual(["Jo Bloggs", "Priya Nair"]);
      const fact = await db.fieldProvenance.findFirstOrThrow({ where: { entityId: contacts[1].id, field: "email" } });
      expect(fact).toMatchObject({ method: "INBOUND_REPLY", status: "UNVERIFIED", value: "priya@ely-dental.example" });
      expect(fact.note).toContain("Referred by Jo Bloggs");
      expect(await db.outreach.count()).toBe(1); // nobody was contacted
    });

    it("does not 'refer' the sender, a known contact, or anything quoted, and never invents a name", async () => {
      const { outreach, company } = await sentOutreach();
      await db.contact.create({ data: { companyId: company.id, name: "Already Known", email: "known@ely-dental.example" } });
      await processHumanReply(reply(outreach.id, "Write to jo@ely-dental.example or known@ely-dental.example or accounts@ely-dental.example\n> old@quoted.example"), deps("REFERRAL"));
      const added = await db.contact.findMany({ where: { companyId: company.id, name: "Referred contact" } });
      expect(added.map((c) => c.email)).toEqual(["accounts@ely-dental.example"]);
    });

    it("a referral with no address in it adds nobody", async () => {
      const { outreach, company } = await sentOutreach();
      await processHumanReply(reply(outreach.id, "I'm forwarding this to my colleague."), deps("REFERRAL"));
      expect(await db.contact.count({ where: { companyId: company.id } })).toBe(1);
    });
  });

  describe("meeting hand-off", () => {
    it("a meeting request gets the real booking link in the draft; other replies don't", async () => {
      process.env.CAL_COM_BOOKING_URL = "https://cal.example/vertixes";
      try {
        const { outreach } = await sentOutreach();
        await processHumanReply(reply(outreach.id, "Can we set up a call?"), deps("REQUEST_MEETING"));
        const meeting = await db.message.findFirstOrThrow({ where: { direction: "INBOUND" } });
        expect(meeting.recommendedResponse).toContain("https://cal.example/vertixes");

        await processHumanReply(reply(outreach.id, "Which systems do you support?"), deps("QUESTION"));
        const q = await db.message.findFirstOrThrow({ where: { direction: "INBOUND", intent: "QUESTION" } });
        expect(q.recommendedResponse).not.toContain("cal.example");
      } finally {
        delete process.env.CAL_COM_BOOKING_URL;
      }
    });
  });

  describe("draft feedback", () => {
    let sink: Awaited<ReturnType<typeof startSmtpSink>>;
    const saved: Record<string, string | undefined> = {};
    beforeAll(async () => {
      sink = await startSmtpSink();
      for (const k of ["SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASSWORD", "SMTP_FROM", "COMPLIANCE_SENDER_NAME", "COMPLIANCE_POSTAL_ADDRESS", "APP_URL", "AUTH_SECRET"]) saved[k] = process.env[k];
      Object.assign(process.env, {
        SMTP_HOST: "127.0.0.1", SMTP_PORT: String(sink.port), SMTP_USER: "sandbox", SMTP_PASSWORD: "sandbox", SMTP_FROM: "sales@vertixes.example",
        COMPLIANCE_SENDER_NAME: "Vertixes Global", COMPLIANCE_POSTAL_ADDRESS: "25 Wharton Street\nHamington 68000\nEngland", APP_URL: "https://app.example.test", AUTH_SECRET: "test-secret-test-secret-test-secret",
      });
    });
    afterAll(async () => {
      for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
      await sink.close();
    });
    beforeEach(() => { sink.mails.length = 0; });

    async function draftedMessage(body = "Tell me more.") {
      const { outreach } = await sentOutreach();
      await processHumanReply(reply(outreach.id, body), deps("INTERESTED"));
      return db.message.findFirstOrThrow({ where: { direction: "INBOUND" }, orderBy: { createdAt: "desc" } });
    }

    it("sending a draft as written counts as accepted", async () => {
      const m = await draftedMessage();
      await approveAndSendResponse(m.id, userId);
      expect(sink.mails).toHaveLength(1);
      expect(await db.draftFeedback.findFirstOrThrow()).toMatchObject({ action: "ACCEPTED", intent: "INTERESTED", finalBody: null, userId });
    });

    it("changing it first counts as edited and keeps both versions", async () => {
      const m = await draftedMessage();
      await approveAndSendResponse(m.id, userId, "Thanks, I'll send details today.");
      expect(await db.draftFeedback.findFirstOrThrow()).toMatchObject({ action: "EDITED", originalBody: "Thanks for your reply. Happy to help with that.", finalBody: "Thanks, I'll send details today." });
    });

    it("dismissing a draft records it and clears the draft; sending the same text back counts as accepted, not edited", async () => {
      const m = await draftedMessage();
      await rejectResponse(m.id, userId, "wrong tone");
      expect(await db.draftFeedback.findFirstOrThrow()).toMatchObject({ action: "REJECTED", reason: "wrong tone" });
      expect((await db.message.findUniqueOrThrow({ where: { id: m.id } })).recommendedResponse).toBeNull();
      await expect(rejectResponse(m.id, userId)).rejects.toThrow(/no drafted response/);

      const m2 = await draftedMessage("Another question please");
      await approveAndSendResponse(m2.id, userId, "Thanks for your reply. Happy to help with that.");
      expect((await db.draftFeedback.findFirstOrThrow({ where: { messageId: m2.id } })).action).toBe("ACCEPTED");
    });

    it("summarises how drafts are treated", async () => {
      const a = await draftedMessage();
      await approveAndSendResponse(a.id, userId);
      const b = await draftedMessage("Second");
      await approveAndSendResponse(b.id, userId, "Edited text");
      const c = await draftedMessage("Third");
      await rejectResponse(c.id, userId);
      expect(await getFeedbackSummary()).toMatchObject({ total: 3, accepted: 1, edited: 1, rejected: 1, acceptanceRate: 1 / 3 });
    });
  });
});
