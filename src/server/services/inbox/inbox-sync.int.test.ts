import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { describeDb, resetDb } from "@/test/db";
import { startSmtpSink } from "@/test/smtp-sink";
import { db } from "@/server/db";
import type { EmailInboxProvider, InboxCursor, InboxFetchResult, InboxSource } from "@/server/providers/email-inbox-provider";
import { approveAndSendResponse, type ReplyDeps } from "../conversations";
import { evaluateGate } from "../send-gate";
import * as fx from "./fixtures";
import { attributeMail, ignoreMail, InboxActionError, listInbox } from "./manage";
import { syncInboxes, type SyncDeps } from "./sync";

const OUR_ID = "20261121.abc123@vertixes.example";

/** A mailbox that hands back whatever UIDs are "new" past the caller's cursor, like the real provider. */
class FakeMailbox implements EmailInboxProvider {
  readonly name = "fake";
  cursors: InboxCursor[] = [];
  failWith: Error | null = null;
  constructor(public mails: { uid: number; raw: string }[], public uidValidity = "1") {}
  isConfigured() { return true; }
  async fetchNew(cursor: InboxCursor): Promise<InboxFetchResult> {
    this.cursors.push({ ...cursor });
    if (this.failWith) throw this.failWith;
    const reset = cursor.uidValidity !== null && cursor.uidValidity !== this.uidValidity;
    const last = reset ? 0 : cursor.lastUid;
    return { uidValidity: this.uidValidity, reset, mails: this.mails.filter((m) => m.uid > last).map((m) => ({ uid: m.uid, source: Buffer.from(m.raw) })) };
  }
}

const okReply: ReplyDeps = {
  classify: async () => ({ intent: "INTERESTED", sentiment: "POSITIVE", confidence: 90, reasoning: "keen" }),
  draft: async () => "Thanks for getting back to us. Happy to share more details.",
};
const deps = (boxes: Record<string, FakeMailbox>, reply: ReplyDeps = okReply): SyncDeps => ({
  sources: async (): Promise<InboxSource[]> => Object.entries(boxes).map(([accountKey, provider]) => ({ accountKey, provider })),
  reply,
  now: () => new Date("2026-11-21T12:00:00Z"),
});

let userId: string;

/** A sent first email (with its Message-ID recorded) and two scheduled follow-ups. */
async function sentOutreach(opts: { contactEmail?: string; sentMessageId?: string | null } = {}) {
  const company = await db.company.create({ data: { name: "Ely Dental", domain: "ely-dental.example", industry: "dentist" } });
  const contact = await db.contact.create({ data: { companyId: company.id, name: "Jo Bloggs", email: opts.contactEmail ?? "jo@ely-dental.example", emailMxStatus: "MX_FOUND" } });
  const lead = await db.lead.create({ data: { companyId: company.id, status: "OUTREACH", leadScore: 80 } });
  const report = await db.researchReport.create({ data: { companyId: company.id, unknowns: [] } });
  const opp = await db.opportunity.create({
    data: { companyId: company.id, leadId: lead.id, researchReportId: report.id, businessFitScore: 1, problemSeverityScore: 1, solutionFitScore: 1, budgetPotentialScore: 1, evidenceConfidenceScore: 1, contactabilityScore: 1, totalScore: 50, tier: "HIGH", weightsSnapshot: {} },
  });
  const outreach = await db.outreach.create({
    data: {
      opportunityId: opp.id, leadId: lead.id, companyId: company.id, contactId: contact.id, status: "SENT", subject: "Appointment reminders for Ely Dental",
      body: "Hello", citedFacts: ["x"], sentAt: new Date("2026-11-20T10:00:00Z"), approvedById: userId,
      sentMessageId: opts.sentMessageId === undefined ? OUR_ID : opts.sentMessageId,
    },
  });
  for (const [step, days] of [[1, 3], [2, 7]] as const) {
    await db.followUp.create({ data: { outreachId: outreach.id, sequenceStep: step, dayOffset: days, scheduledFor: new Date(Date.now() + days * 86400000), status: "SCHEDULED" } });
  }
  return { company, contact, lead, outreach };
}

describeDb("inbox sync against real Postgres", () => {
  beforeAll(() => {
    Object.assign(process.env, { COMPLIANCE_SENDER_NAME: "Vertixes Global", COMPLIANCE_POSTAL_ADDRESS: "25 Wharton Street\nHamington 68000\nEngland", APP_URL: "https://app.example.test", AUTH_SECRET: "test-secret-test-secret-test-secret" });
  });
  beforeEach(async () => {
    await resetDb();
    userId = (await db.user.create({ data: { email: "reviewer@example.test", name: "Reviewer", passwordHash: "x" } })).id;
  });
  afterAll(async () => {
    await db.$disconnect();
  });

  // ─────────────────────────────── nothing is lost, nothing is stored twice ───────────────────────────────

  describe("storing everything", () => {
    it("keeps every message: replies, mail it can't place, auto-replies and bounces alike, and advances the cursor", async () => {
      await sentOutreach();
      const box = new FakeMailbox([
        { uid: 11, raw: fx.humanReply },
        { uid: 12, raw: fx.strangerMail },
        { uid: 13, raw: fx.outOfOffice },
        { uid: 14, raw: fx.hardBounceDsn },
      ]);
      const s = await syncInboxes(deps({ env: box }));
      expect(s).toMatchObject({ fetched: 4, stored: 4, duplicates: 0, humanReplies: 2, autoReplies: 1, bounces: 1, errors: [] });
      expect(await db.mailMessage.count()).toBe(4);
      const stranger = await db.mailMessage.findFirstOrThrow({ where: { fromEmail: "pat@unrelated.example" } });
      expect(stranger).toMatchObject({ status: "UNMATCHED", kind: "HUMAN", outreachId: null });
      expect(stranger.bodyText).toContain("partnership"); // kept, so a person can read it
      expect(await db.mailAccountSyncState.findFirstOrThrow()).toMatchObject({ accountKey: "env", lastUid: 14, uidValidity: "1", lastError: null });
    });

    it("a second sync reads only past the cursor; re-delivery of the same mail stores nothing new", async () => {
      await sentOutreach();
      const box = new FakeMailbox([{ uid: 11, raw: fx.humanReply }]);
      await syncInboxes(deps({ env: box }));
      await syncInboxes(deps({ env: box }));
      expect(box.cursors[1]).toEqual({ uidValidity: "1", lastUid: 11 });
      expect(await db.mailMessage.count()).toBe(1);

      // The server renumbers the mailbox (UIDVALIDITY changes) and shows the same mail under new UIDs.
      box.uidValidity = "2";
      box.mails = [{ uid: 1, raw: fx.humanReply }];
      const s = await syncInboxes(deps({ env: box }));
      expect(s).toMatchObject({ fetched: 1, stored: 0, duplicates: 1 });
      expect(await db.mailMessage.count()).toBe(1);
      expect(await db.mailAccountSyncState.findFirstOrThrow()).toMatchObject({ uidValidity: "2", lastUid: 1 });
    });

    it("mail with no Message-ID gets a stable identity and is not stored twice", async () => {
      const box = new FakeMailbox([{ uid: 5, raw: fx.noMessageId }]);
      await syncInboxes(deps({ env: box }));
      box.uidValidity = "1"; // same mailbox, cursor lost
      await db.mailAccountSyncState.deleteMany();
      await syncInboxes(deps({ env: box }));
      expect(await db.mailMessage.count()).toBe(1);
      expect((await db.mailMessage.findFirstOrThrow()).messageId).toBe("imap:env:1:5");
    });

    it("an unreadable message is recorded rather than lost", async () => {
      const box = new FakeMailbox([{ uid: 9, raw: "\u0000\u0000" }]);
      const s = await syncInboxes(deps({ env: box }));
      expect(s.stored).toBe(1);
      expect(await db.mailMessage.count()).toBe(1);
    });

    it("two mailboxes are kept separate, even if the same Message-ID appears in both", async () => {
      const a = new FakeMailbox([{ uid: 1, raw: fx.strangerMail }]);
      const b = new FakeMailbox([{ uid: 1, raw: fx.strangerMail }]);
      await syncInboxes(deps({ acct1: a, acct2: b }));
      expect(await db.mailMessage.count()).toBe(2);
      expect((await db.mailAccountSyncState.findMany()).map((x) => x.accountKey).sort()).toEqual(["acct1", "acct2"]);
    });

    it("a failing mailbox records its error, leaves its cursor alone, and doesn't stop the others", async () => {
      const bad = new FakeMailbox([]);
      bad.failWith = new Error("login failed");
      const good = new FakeMailbox([{ uid: 3, raw: fx.strangerMail }]);
      const s = await syncInboxes(deps({ bad, good }));
      expect(s.errors).toEqual(["bad: login failed"]);
      expect(s.stored).toBe(1);
      const badState = await db.mailAccountSyncState.findFirstOrThrow({ where: { accountKey: "bad" } });
      expect(badState).toMatchObject({ lastUid: 0, lastError: "login failed" });
    });
  });

  // ─────────────────────────────────────────── threading ───────────────────────────────────────────

  describe("threading by headers", () => {
    it("a reply is attributed by In-Reply-To, becomes a conversation message, and stops the follow-ups", async () => {
      const { outreach, lead } = await sentOutreach();
      const s = await syncInboxes(deps({ env: new FakeMailbox([{ uid: 1, raw: fx.humanReply }]) }));
      expect(s).toMatchObject({ matched: 1, repliesProcessed: 1, processingFailures: 0 });

      const mail = await db.mailMessage.findFirstOrThrow();
      expect(mail).toMatchObject({ status: "MATCHED", matchedBy: "in-reply-to", outreachId: outreach.id });
      expect(mail.processedAt).not.toBeNull();
      const msg = await db.message.findFirstOrThrow({ where: { direction: "INBOUND" } });
      expect(msg).toMatchObject({ fromEmail: "jo@ely-dental.example", externalMessageId: "<CAF3x9reply001@mail.gmail.com>", intent: "INTERESTED" });
      expect((await db.lead.findUniqueOrThrow({ where: { id: lead.id } })).status).toBe("REPLIED");
      expect((await db.followUp.findMany({ where: { outreachId: outreach.id } })).every((f) => f.status === "STOPPED")).toBe(true);
    });

    it("a reply from a colleague's different address still lands on the right thread", async () => {
      const { outreach } = await sentOutreach();
      await syncInboxes(deps({ env: new FakeMailbox([{ uid: 1, raw: fx.humanReply }, { uid: 2, raw: fx.aliasReply }]) }));
      const alias = await db.mailMessage.findFirstOrThrow({ where: { fromEmail: "manager@ely-dental-group.example" } });
      expect(alias).toMatchObject({ status: "MATCHED", outreachId: outreach.id });
      expect(["in-reply-to", "references", "thread"]).toContain(alias.matchedBy);
      const thread = await db.mailThread.findMany();
      expect(thread).toHaveLength(1); // both messages share one conversation
      expect(await db.mailMessage.count({ where: { threadId: thread[0].id } })).toBe(2);
      expect(await db.message.count({ where: { direction: "INBOUND" } })).toBe(2);
    });

    it("the sender address is only a fallback, and says so", async () => {
      const { outreach } = await sentOutreach({ sentMessageId: null }); // we never recorded our Message-ID
      await syncInboxes(deps({ env: new FakeMailbox([{ uid: 1, raw: fx.humanReply }]) }));
      expect(await db.mailMessage.findFirstOrThrow()).toMatchObject({ status: "MATCHED", matchedBy: "sender", outreachId: outreach.id });
    });

    it("mail that names nothing of ours and comes from nobody we know is not forced onto a lead", async () => {
      await sentOutreach();
      await syncInboxes(deps({ env: new FakeMailbox([{ uid: 1, raw: fx.strangerMail }]) }));
      expect(await db.mailMessage.findFirstOrThrow()).toMatchObject({ status: "UNMATCHED", outreachId: null, matchedBy: null });
      expect(await db.message.count()).toBe(0);
    });

    it("threads by a follow-up's Message-ID as well as the first email's", async () => {
      const { outreach } = await sentOutreach({ sentMessageId: "first-email@vertixes.example" });
      await db.followUp.updateMany({ where: { outreachId: outreach.id, sequenceStep: 1 }, data: { sentMessageId: OUR_ID, status: "SENT" } });
      await syncInboxes(deps({ env: new FakeMailbox([{ uid: 1, raw: fx.humanReply }]) })); // replies to OUR_ID (the follow-up)
      expect(await db.mailMessage.findFirstOrThrow()).toMatchObject({ outreachId: outreach.id, matchedBy: "in-reply-to" });
    });
  });

  // ─────────────────────────────────────────── bounces ───────────────────────────────────────────

  describe("bounces", () => {
    it("a permanent bounce suppresses the address, stops follow-ups, records it, and is NOT a reply", async () => {
      const { outreach, lead } = await sentOutreach({ contactEmail: "ghost@ely-dental.example" });
      const s = await syncInboxes(deps({ env: new FakeMailbox([{ uid: 1, raw: fx.hardBounceDsn }]) }));
      expect(s).toMatchObject({ bounces: 1, bouncesSuppressed: 1, repliesProcessed: 0 });

      expect(await db.mailMessage.findFirstOrThrow()).toMatchObject({ kind: "BOUNCE", matchedBy: "bounced-message", bouncePermanent: true, bounceStatus: "5.1.1" });
      const suppression = await db.suppressionEntry.findFirstOrThrow();
      expect(suppression).toMatchObject({ email: "ghost@ely-dental.example", reason: "BOUNCED_HARD" });
      const o = await db.outreach.findUniqueOrThrow({ where: { id: outreach.id } });
      expect(o.bouncedAt).not.toBeNull();
      expect(o.bounceReason).toContain("5.1.1");
      expect((await db.followUp.findMany({ where: { outreachId: outreach.id } })).every((f) => f.status === "STOPPED")).toBe(true);
      expect((await db.lead.findUniqueOrThrow({ where: { id: lead.id } })).status).toBe("OUTREACH"); // not "REPLIED"
      expect(await db.message.count()).toBe(0); // no conversation: nobody replied
      // ...and SendGate now refuses that address.
      expect(await evaluateGate({ kind: "OUTREACH", to: "ghost@ely-dental.example", approvedByUserId: userId })).toMatchObject({ allowed: false, code: "SUPPRESSED" });
    });

    it("a temporary failure changes nothing: a full mailbox is not a dead address", async () => {
      const { outreach } = await sentOutreach({ contactEmail: "full@ely-dental.example" });
      await syncInboxes(deps({ env: new FakeMailbox([{ uid: 1, raw: fx.softBounceDsn }]) }));
      expect(await db.suppressionEntry.count()).toBe(0);
      expect((await db.followUp.findMany({ where: { outreachId: outreach.id } })).every((f) => f.status === "SCHEDULED")).toBe(true);
      expect((await db.outreach.findUniqueOrThrow({ where: { id: outreach.id } })).bouncedAt).toBeNull();
    });

    it("a bounce that doesn't say whether it's permanent is recorded, not acted on", async () => {
      await sentOutreach({ contactEmail: "someone@vague.example", sentMessageId: null });
      await syncInboxes(deps({ env: new FakeMailbox([{ uid: 1, raw: fx.ambiguousBounce }]) }));
      expect(await db.mailMessage.findFirstOrThrow()).toMatchObject({ kind: "BOUNCE", bouncePermanent: null });
      expect(await db.suppressionEntry.count()).toBe(0);
    });

    it("a 'bounce' we can't tie to anything we sent cannot suppress an address (forgery-proof)", async () => {
      await sentOutreach({ sentMessageId: "something-else@vertixes.example" });
      const s = await syncInboxes(deps({ env: new FakeMailbox([{ uid: 1, raw: fx.plainTextBounce }]) })); // names nobody we emailed
      expect(await db.mailMessage.findFirstOrThrow()).toMatchObject({ kind: "BOUNCE", status: "UNMATCHED" });
      expect(s.bouncesSuppressed).toBe(0);
      expect(await db.suppressionEntry.count()).toBe(0);
    });

    it("a permanent bounce for an address that isn't one of our contacts is not suppressed automatically", async () => {
      await sentOutreach(); // contact is jo@..., but the DSN says ghost@... failed
      await syncInboxes(deps({ env: new FakeMailbox([{ uid: 1, raw: fx.hardBounceDsn }]) }));
      expect(await db.mailMessage.findFirstOrThrow()).toMatchObject({ status: "MATCHED" });
      expect(await db.suppressionEntry.count()).toBe(0);
    });
  });

  describe("auto-replies", () => {
    it("an out-of-office is shown against the right email but isn't a reply: no conversation, follow-ups continue", async () => {
      const { outreach, lead } = await sentOutreach();
      const s = await syncInboxes(deps({ env: new FakeMailbox([{ uid: 1, raw: fx.outOfOffice }]) }));
      expect(s).toMatchObject({ autoReplies: 1, repliesProcessed: 0 });
      expect(await db.mailMessage.findFirstOrThrow()).toMatchObject({ kind: "AUTO_REPLY", status: "MATCHED", outreachId: outreach.id });
      expect(await db.message.count()).toBe(0);
      expect((await db.lead.findUniqueOrThrow({ where: { id: lead.id } })).status).toBe("OUTREACH");
      expect((await db.followUp.findMany({ where: { outreachId: outreach.id } })).every((f) => f.status === "SCHEDULED")).toBe(true);
    });
  });

  // ───────────────────────────── processing failures never lose mail ─────────────────────────────

  describe("resilience", () => {
    it("if classification fails, the message stays stored and is retried on the next sync", async () => {
      await sentOutreach();
      const box = new FakeMailbox([{ uid: 1, raw: fx.humanReply }]);
      const failing: ReplyDeps = { ...okReply, classify: async () => { throw new Error("AI provider unavailable"); } };

      const first = await syncInboxes(deps({ env: box }, failing));
      expect(first).toMatchObject({ stored: 1, processingFailures: 1, repliesProcessed: 0 });
      expect((await db.mailMessage.findFirstOrThrow()).processedAt).toBeNull();
      expect(await db.message.count()).toBe(0);

      const second = await syncInboxes(deps({ env: box }, okReply)); // nothing new in the mailbox
      expect(second).toMatchObject({ fetched: 0, repliesProcessed: 1, processingFailures: 0 });
      expect(await db.message.count({ where: { direction: "INBOUND" } })).toBe(1);
      expect((await db.mailMessage.findFirstOrThrow()).processedAt).not.toBeNull();
    });

    it("processing the same message twice records one conversation message", async () => {
      await sentOutreach();
      const box = new FakeMailbox([{ uid: 1, raw: fx.humanReply }]);
      await syncInboxes(deps({ env: box }));
      await db.mailMessage.updateMany({ data: { processedAt: null } }); // pretend it was never marked done
      await syncInboxes(deps({ env: box }));
      expect(await db.message.count({ where: { direction: "INBOUND" } })).toBe(1);
    });

    it("a message already recorded before M7 (Message-ID stored with brackets) is not duplicated", async () => {
      const { outreach } = await sentOutreach();
      const conv = await db.conversation.create({ data: { outreachId: outreach.id, leadId: outreach.leadId, companyId: outreach.companyId } });
      await db.message.create({ data: { conversationId: conv.id, direction: "INBOUND", body: "old", externalMessageId: "<CAF3x9reply001@mail.gmail.com>" } });
      await syncInboxes(deps({ env: new FakeMailbox([{ uid: 1, raw: fx.humanReply }]) }));
      expect(await db.message.count({ where: { direction: "INBOUND" } })).toBe(1);
    });
  });

  // ─────────────────────────────── the unmatched queue ───────────────────────────────

  describe("unmatched queue", () => {
    it("lists views with counts, and a person can attach a message to a lead, which then flows through normal handling", async () => {
      const { outreach, lead } = await sentOutreach();
      await syncInboxes(deps({ env: new FakeMailbox([{ uid: 1, raw: fx.strangerMail }, { uid: 2, raw: fx.outOfOffice }]) }));
      const view = await listInbox("unmatched");
      expect(view.counts).toMatchObject({ unmatched: 1 });
      expect(view.messages[0]).toMatchObject({ fromEmail: "pat@unrelated.example", status: "UNMATCHED" });

      await attributeMail(view.messages[0].id, outreach.id, userId, { reply: okReply });
      const mail = await db.mailMessage.findUniqueOrThrow({ where: { id: view.messages[0].id } });
      expect(mail).toMatchObject({ status: "MATCHED", matchedBy: "manual", outreachId: outreach.id, attributedById: userId });
      expect(mail.processedAt).not.toBeNull();
      expect(await db.message.count({ where: { direction: "INBOUND" } })).toBe(1);
      expect((await db.lead.findUniqueOrThrow({ where: { id: lead.id } })).status).toBe("REPLIED");
      expect(await db.auditLog.count({ where: { action: "inbox.attribute" } })).toBe(1);
    });

    it("can't attach to an email that wasn't sent, or re-attach a matched message", async () => {
      const { outreach } = await sentOutreach();
      await syncInboxes(deps({ env: new FakeMailbox([{ uid: 1, raw: fx.strangerMail }]) }));
      const m = await db.mailMessage.findFirstOrThrow();
      await db.outreach.update({ where: { id: outreach.id }, data: { status: "PENDING_APPROVAL" } });
      await expect(attributeMail(m.id, outreach.id, userId, { reply: okReply })).rejects.toThrow(InboxActionError);
      await db.outreach.update({ where: { id: outreach.id }, data: { status: "SENT" } });
      await attributeMail(m.id, outreach.id, userId, { reply: okReply });
      await expect(attributeMail(m.id, outreach.id, userId, { reply: okReply })).rejects.toThrow(/already attached/);
    });

    it("ignoring a message wipes its body so unrelated personal mail doesn't linger", async () => {
      await syncInboxes(deps({ env: new FakeMailbox([{ uid: 1, raw: fx.strangerMail }]) }));
      const m = await db.mailMessage.findFirstOrThrow();
      await ignoreMail(m.id, userId);
      const after = await db.mailMessage.findUniqueOrThrow({ where: { id: m.id } });
      expect(after).toMatchObject({ status: "IGNORED", bodyText: "" });
      expect((await listInbox("all")).messages).toHaveLength(0);
    });
  });
});

// ─────────────────────── replying from the app threads under what they wrote ───────────────────────

describeDb("replying from the app", () => {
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
  beforeEach(async () => {
    await resetDb();
    sink.mails.length = 0;
    userId = (await db.user.create({ data: { email: "reviewer@example.test", name: "Reviewer", passwordHash: "x" } })).id;
  });

  it("answers the colleague who wrote (not just the contact on file), threaded under their message, and keeps our Message-ID", async () => {
    await sentOutreach();
    await syncInboxes(deps({ env: new FakeMailbox([{ uid: 1, raw: fx.humanReply }, { uid: 2, raw: fx.aliasReply }]) }));
    const aliasMsg = await db.message.findFirstOrThrow({ where: { fromEmail: "manager@ely-dental-group.example" } });

    const out = await approveAndSendResponse(aliasMsg.id, userId);
    expect(sink.mails).toHaveLength(1);
    const mail = sink.mails[0];
    expect(mail.to).toEqual(["manager@ely-dental-group.example"]); // the person who wrote
    expect(mail.headers["in-reply-to"]).toBe("<alias-reply-777@outlook.example>");
    expect(mail.headers.references).toContain("<20261121.abc123@vertixes.example>");
    expect(mail.headers.references).toContain("<caf3x9reply001@mail.gmail.com>");
    expect(mail.headers.references).toContain("<alias-reply-777@outlook.example>");
    expect(mail.headers.subject).toBe("Re: Re: Appointment reminders for Ely Dental".replace("Re: Re:", "Re:"));
    expect(out.externalMessageId).toBeTruthy(); // our own Message-ID is stored for the next reply in the chain
  });
});
