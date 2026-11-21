import { describe, expect, it } from "vitest";
import { classifyMail, parseDeliveryStatus } from "./classify";
import * as fx from "./fixtures";
import { parseInbound } from "./parse";
import { ancestorIds, buildReplyHeaders, normalizeMessageId, parseReferences, replySubject, synthesizeMessageId, threadRoot } from "./threading";

const OUR_ID = "20261121.abc123@vertixes.example";

describe("threading helpers", () => {
  it("normalises Message-IDs", () => {
    expect(normalizeMessageId("<ABC@Host.Example>")).toBe("abc@host.example");
    expect(normalizeMessageId("  <a@b>  ")).toBe("a@b");
    expect(normalizeMessageId("a@b")).toBe("a@b");
    expect(normalizeMessageId("")).toBeNull();
    expect(normalizeMessageId(null)).toBeNull();
  });
  it("parses References in order without duplicates, however they are folded", () => {
    expect(parseReferences("<a@x> <b@x>\r\n <c@x> <a@x>")).toEqual(["a@x", "b@x", "c@x"]);
    expect(parseReferences(["<a@x>", "<b@x>"])).toEqual(["a@x", "b@x"]);
    expect(parseReferences(undefined)).toEqual([]);
  });
  it("ancestors are nearest first and the thread root is the first message", () => {
    const m = { messageId: "me@x", inReplyTo: "c@x", references: ["a@x", "b@x", "c@x"] };
    expect(ancestorIds(m)).toEqual(["c@x", "b@x", "a@x"]);
    expect(threadRoot(m)).toBe("a@x");
    expect(threadRoot({ messageId: "me@x", inReplyTo: "p@x", references: [] })).toBe("p@x");
    expect(threadRoot({ messageId: "me@x", references: [] })).toBe("me@x");
  });
  it("builds reply headers that chain the whole conversation", () => {
    const h = buildReplyHeaders({ messageId: "p@x", rawMessageId: "<P@x>", references: ["a@x"] });
    expect(h["In-Reply-To"]).toBe("<P@x>");
    expect(h.References).toBe("<a@x> <P@x>");
    expect(buildReplyHeaders({ messageId: "p@x", references: [] })).toEqual({ "In-Reply-To": "<p@x>", References: "<p@x>" });
  });
  it("synthesises a stable id for mail without one, and prefixes replies once", () => {
    expect(synthesizeMessageId("acct", "123", 42)).toBe("imap:acct:123:42");
    expect(replySubject("Hello")).toBe("Re: Hello");
    expect(replySubject("RE: Hello")).toBe("RE: Hello");
    expect(replySubject(null)).toBe("Re: your message");
  });
});

describe("parseInbound on real-shaped messages", () => {
  it("a human reply is threaded to what we sent, and quoted-printable is decoded", async () => {
    const m = await parseInbound(fx.humanReply);
    expect(m.classification.kind).toBe("HUMAN");
    expect(m.fromEmail).toBe("jo@ely-dental.example");
    expect(m.fromName).toBe("Jo Bloggs");
    expect(m.messageId).toBe("caf3x9reply001@mail.gmail.com");
    expect(m.rawMessageId).toBe("<CAF3x9reply001@mail.gmail.com>");
    expect(m.inReplyTo).toBe(OUR_ID);
    expect(m.references).toEqual([OUR_ID]);
    expect(m.bodyText).toContain("we're interested");
    expect(m.bodyText).toContain("—"); // =E2=80=94 decoded
    expect(m.toEmails).toEqual(["sales@vertixes.example"]);
  });

  it("an alias reply from a different address still carries the whole chain", async () => {
    const m = await parseInbound(fx.aliasReply);
    expect(m.classification.kind).toBe("HUMAN");
    expect(m.fromEmail).toBe("manager@ely-dental-group.example");
    expect(ancestorIds(m)).toEqual(["caf3x9reply001@mail.gmail.com", OUR_ID]);
    expect(threadRoot({ ...m, messageId: m.messageId! })).toBe(OUR_ID);
  });

  it("HTML-only mail is readable as text", async () => {
    const m = await parseInbound(fx.strangerMail);
    expect(m.bodyText).toContain("partnership");
    expect(m.bodyText).not.toContain("<b>");
    expect(m.inReplyTo).toBeNull();
    expect(m.references).toEqual([]);
  });

  it("mail with no Message-ID parses without one (the sync gives it a stable id)", async () => {
    const m = await parseInbound(fx.noMessageId);
    expect(m.messageId).toBeNull();
    expect(m.fromEmail).toBe("legacy@old.example");
  });

  it("caps very long bodies", async () => {
    const m = await parseInbound(fx.noMessageId.replace("Plain note.", "x".repeat(50_000)));
    expect(m.bodyText.length).toBe(20_000);
  });
});

describe("bounce detection", () => {
  it("a permanent DSN: recipient, status, permanence, and WHICH of our emails bounced", async () => {
    const m = await parseInbound(fx.hardBounceDsn);
    expect(m.classification).toMatchObject({
      kind: "BOUNCE",
      bounce: { recipient: "ghost@ely-dental.example", status: "5.1.1", permanent: true, originalMessageId: OUR_ID },
    });
  });

  it("a delayed delivery is a temporary bounce and must not look permanent", async () => {
    const m = await parseInbound(fx.softBounceDsn);
    expect(m.classification).toMatchObject({
      kind: "BOUNCE",
      bounce: { recipient: "full@ely-dental.example", status: "4.2.2", permanent: false, originalMessageId: OUR_ID },
    });
  });

  it("a plain-text bounce with no DSN part is still recognised, with the recipient and a permanent verdict", async () => {
    const m = await parseInbound(fx.plainTextBounce);
    expect(m.classification).toMatchObject({ kind: "BOUNCE", bounce: { recipient: "nobody@old-practice.example", status: "5.1.1", permanent: true } });
  });

  it("an ambiguous bounce says 'don't know' rather than guessing permanent", async () => {
    const m = await parseInbound(fx.ambiguousBounce);
    expect(m.classification).toMatchObject({ kind: "BOUNCE", bounce: { recipient: "someone@vague.example", permanent: null } });
  });

  it("a bounce is never mistaken for an auto-reply even though it carries Auto-Submitted", async () => {
    expect((await parseInbound(fx.hardBounceDsn)).classification.kind).toBe("BOUNCE");
  });

  it("a person who merely writes 'delivery failed' is not a bounce", () => {
    const c = classifyMail({ fromEmail: "jo@ely-dental.example", subject: "Delivery failed last time", headers: {}, contentType: "text/plain", deliveryStatus: null, originalMessage: null, bodyText: "Your last delivery failed, please resend." });
    expect(c.kind).toBe("HUMAN");
  });

  it("parses DSN fields directly, including folded diagnostics", () => {
    const d = parseDeliveryStatus("Reporting-MTA: dns; x\r\n\r\nFinal-Recipient: rfc822; A@B.com\r\nAction: failed\r\nStatus: 5.2.2\r\nDiagnostic-Code: smtp;\r\n 552 mailbox full\r\n");
    expect(d).toEqual({ recipient: "a@b.com", action: "failed", status: "5.2.2", diagnostic: "552 mailbox full" });
  });
});

describe("auto-reply detection", () => {
  it("an out-of-office is an auto-reply, not a human reply", async () => {
    const m = await parseInbound(fx.outOfOffice);
    expect(m.classification).toMatchObject({ kind: "AUTO_REPLY" });
    expect(m.inReplyTo).toBe(OUR_ID); // still threaded so it can be shown against the right email
  });
  it("one that only shows in its subject is still caught", async () => {
    expect((await parseInbound(fx.subjectOnlyAutoReply)).classification.kind).toBe("AUTO_REPLY");
  });
  it("Auto-Submitted: no means a person wrote it", () => {
    const c = classifyMail({ fromEmail: "a@b.c", subject: "Hi", headers: { "auto-submitted": "no" }, contentType: null, deliveryStatus: null, originalMessage: null, bodyText: "x" });
    expect(c.kind).toBe("HUMAN");
  });
  it("ordinary replies, including the quoted original, are human", async () => {
    expect((await parseInbound(fx.humanReply)).classification.kind).toBe("HUMAN");
    expect((await parseInbound(fx.strangerMail)).classification.kind).toBe("HUMAN");
  });
});
