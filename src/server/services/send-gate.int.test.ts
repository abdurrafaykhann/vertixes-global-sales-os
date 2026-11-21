import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { describeDb, resetDb } from "@/test/db";
import { db } from "@/server/db";
import type { EmailMessage, EmailProvider } from "@/server/providers/email-provider";
import { GET, POST } from "@/app/api/unsubscribe/route";
import { buildUnsubscribeUrl } from "./compliance";
import { evaluateGate, sendViaGate, SendBlockedError } from "./send-gate";
import { addSuppression, removeSuppression } from "./suppression";

function fakeProvider() {
  const sent: EmailMessage[] = [];
  const provider: EmailProvider = {
    name: "fake",
    isConfigured: () => true,
    send: async (m) => {
      sent.push(m);
      return { messageId: "fake-1" };
    },
  };
  return { provider, sent };
}

describeDb("SendGate + suppression against real Postgres", () => {
  let userId: string;

  beforeAll(() => {
    process.env.AUTH_SECRET = "integration-test-secret";
    process.env.COMPLIANCE_SENDER_NAME = "Test Sender Ltd";
    process.env.COMPLIANCE_POSTAL_ADDRESS = "1 Example Street\\nTest City";
  });

  beforeEach(async () => {
    await resetDb();
    const user = await db.user.create({ data: { email: "tester@example.invalid", name: "Tester", passwordHash: "x", role: "MEMBER" } });
    userId = user.id;
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  const outreach = (to: string) => ({ kind: "OUTREACH" as const, to, approvedByUserId: userId });

  it("allows an approved outreach to an address that is not suppressed", async () => {
    expect((await evaluateGate(outreach("lead@acme.example"))).allowed).toBe(true);
  });

  it("blocks a suppressed address, case-insensitively, and adding it twice stores one row", async () => {
    await addSuppression({ email: "Lead@Acme.Example", reason: "UNSUBSCRIBED", source: "test" });
    await addSuppression({ email: "lead@acme.example", reason: "UNSUBSCRIBED", source: "test" });
    expect(await db.suppressionEntry.count()).toBe(1);

    const decision = await evaluateGate(outreach("LEAD@acme.example"));
    expect(decision).toMatchObject({ allowed: false, code: "SUPPRESSED" });
  });

  it("never lets mail through to a company flagged as demo data, but sends to the same address at a real company", async () => {
    const demo = await db.company.create({ data: { name: "Demo Co", domain: "demo.example", isDemo: true } });
    const real = await db.company.create({ data: { name: "Real Co", domain: "real.example" } });
    for (const kind of ["OUTREACH", "REPLY", "FOLLOWUP"] as const) {
      expect(await evaluateGate({ kind, to: "someone@demo.example", companyId: demo.id, approvedByUserId: userId })).toMatchObject({ allowed: false, code: "DEMO_RECORD" });
    }
    expect((await evaluateGate({ kind: "OUTREACH", to: "someone@real.example", companyId: real.id, approvedByUserId: userId })).allowed).toBe(true);
    const { provider, sent } = fakeProvider();
    await expect(sendViaGate({ kind: "OUTREACH", to: "someone@demo.example", companyId: demo.id, approvedByUserId: userId, provider, message: { to: "someone@demo.example", subject: "s", body: "b" } })).rejects.toMatchObject({ code: "DEMO_RECORD" });
    expect(sent).toHaveLength(0);
  });

  it("a domain suppression covers subdomains but not look-alike domains", async () => {
    await addSuppression({ domain: "blocked.example", reason: "MANUAL", source: "test" });
    expect(await evaluateGate(outreach("a@blocked.example"))).toMatchObject({ allowed: false, code: "SUPPRESSED" });
    expect(await evaluateGate(outreach("a@mail.blocked.example"))).toMatchObject({ allowed: false, code: "SUPPRESSED" });
    expect((await evaluateGate(outreach("a@notblocked.example"))).allowed).toBe(true);
    expect((await evaluateGate(outreach("a@blocked.example.evil.test"))).allowed).toBe(true);
  });

  it("removing a suppression unblocks the address and both changes are audited with an actor", async () => {
    const entry = await addSuppression({ email: "x@acme.example", reason: "MANUAL", source: "test", userId });
    expect((await evaluateGate(outreach("x@acme.example"))).allowed).toBe(false);

    await removeSuppression(entry.id, userId);
    expect((await evaluateGate(outreach("x@acme.example"))).allowed).toBe(true);

    const actions = (await db.auditLog.findMany({ orderBy: { createdAt: "asc" } })).map((a) => a.action);
    expect(actions).toEqual(["suppression.add", "suppression.remove"]);
  });

  it("sendViaGate never hands a blocked message to the provider", async () => {
    await addSuppression({ email: "blocked@acme.example", reason: "COMPLAINT", source: "test" });
    const { provider, sent } = fakeProvider();

    await expect(
      sendViaGate({ ...outreach("blocked@acme.example"), provider, message: { to: "blocked@acme.example", subject: "Hi", body: "Body." } }),
    ).rejects.toBeInstanceOf(SendBlockedError);
    expect(sent).toHaveLength(0);

    // The block itself is audited.
    expect(await db.auditLog.count({ where: { action: "send.blocked" } })).toBe(1);
  });

  it("sendViaGate adds the identity footer and one-click unsubscribe headers to an allowed outreach", async () => {
    const { provider, sent } = fakeProvider();
    await sendViaGate({ ...outreach("ok@acme.example"), provider, message: { to: "ok@acme.example", subject: "Hi", body: "Hello there." } });

    expect(sent).toHaveLength(1);
    expect(sent[0].body.startsWith("Hello there.")).toBe(true);
    expect(sent[0].body).toContain("Test Sender Ltd");
    expect(sent[0].body).toContain("Test City");
    expect(sent[0].body).toMatch(/Unsubscribe: http/);
    expect(Object.keys(sent[0].headers ?? {})).toEqual(["List-Unsubscribe", "List-Unsubscribe-Post"]);
  });

  it("an unreviewed follow-up is blocked at the gate, whatever the caller does", async () => {
    const { provider, sent } = fakeProvider();
    await expect(
      sendViaGate({ kind: "FOLLOWUP", to: "ok@acme.example", approvedByUserId: null, provider, message: { to: "ok@acme.example", subject: "Hi", body: "Hello." } }),
    ).rejects.toMatchObject({ code: "NOT_APPROVED" });
    expect(sent).toHaveLength(0);
  });

  describe("unsubscribe endpoint", () => {
    const url = () => buildUnsubscribeUrl("person@acme.example", "http://localhost:3000");

    it("GET only shows a confirmation and never changes state (safe against link scanners)", async () => {
      const res = await GET(new Request(url()));
      expect(res.status).toBe(200);
      expect(await db.suppressionEntry.count()).toBe(0);
    });

    it("POST (one-click) suppresses the address, idempotently, and the gate then blocks it", async () => {
      const post = () => POST(new Request(url(), { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "List-Unsubscribe=One-Click" }));
      expect((await post()).status).toBe(200);
      expect((await post()).status).toBe(200);
      expect(await db.suppressionEntry.count()).toBe(1);
      expect(await evaluateGate(outreach("person@acme.example"))).toMatchObject({ allowed: false, code: "SUPPRESSED" });
    });

    it("a forged token is rejected and suppresses nothing", async () => {
      const res = await POST(new Request("http://localhost:3000/api/unsubscribe?t=forged.token", { method: "POST" }));
      expect(res.status).toBe(400);
      expect(await db.suppressionEntry.count()).toBe(0);
    });
  });
});
