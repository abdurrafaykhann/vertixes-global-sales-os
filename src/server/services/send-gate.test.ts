import { describe, expect, it } from "vitest";
import { decideSend, type GateFacts, type SendKind } from "./send-gate";

const ok = (kind: SendKind, over: Partial<GateFacts> = {}): GateFacts => ({
  kind,
  recipientValid: true,
  suppression: null,
  companyUnsubscribed: false,
  hasHumanApproval: true,
  followUpAutoSendEnabled: false,
  complianceConfigured: true,
  ...over,
});

const blockedCode = (f: GateFacts) => {
  const d = decideSend(f);
  return d.allowed ? null : d.code;
};

describe("SendGate decision table", () => {
  it("allows an approved, compliant, unsuppressed OUTREACH", () => {
    expect(decideSend(ok("OUTREACH")).allowed).toBe(true);
  });

  it("allows an approved REPLY even when compliance is not configured (no footer on replies)", () => {
    expect(decideSend(ok("REPLY", { complianceConfigured: false })).allowed).toBe(true);
  });

  it("blocks an invalid recipient first", () => {
    expect(blockedCode(ok("OUTREACH", { recipientValid: false }))).toBe("INVALID_RECIPIENT");
  });

  it.each<SendKind>(["OUTREACH", "REPLY", "FOLLOWUP"])("blocks a suppressed address for %s", (kind) => {
    const f = ok(kind, {
      suppression: { reason: "UNSUBSCRIBED", scope: "email", value: "a@b.com" },
      followUpAutoSendEnabled: true,
    });
    expect(blockedCode(f)).toBe("SUPPRESSED");
  });

  it("reports a domain-level suppression distinctly", () => {
    const d = decideSend(ok("OUTREACH", { suppression: { reason: "MANUAL", scope: "domain", value: "b.com" } }));
    expect(d.allowed).toBe(false);
    if (!d.allowed) expect(d.reason).toMatch(/domain/);
  });

  it.each<SendKind>(["OUTREACH", "REPLY", "FOLLOWUP"])("blocks when the company has unsubscribed (%s)", (kind) => {
    expect(blockedCode(ok(kind, { companyUnsubscribed: true, followUpAutoSendEnabled: true }))).toBe(
      "COMPANY_UNSUBSCRIBED",
    );
  });

  it("requires human approval for OUTREACH and REPLY — auto-send switch does not help", () => {
    for (const kind of ["OUTREACH", "REPLY"] as const) {
      expect(blockedCode(ok(kind, { hasHumanApproval: false, followUpAutoSendEnabled: true }))).toBe("NOT_APPROVED");
    }
  });

  describe("FOLLOWUP (audit F-01)", () => {
    it("is blocked when unreviewed and auto-send is off — regardless of the caller", () => {
      expect(blockedCode(ok("FOLLOWUP", { hasHumanApproval: false, followUpAutoSendEnabled: false }))).toBe(
        "NOT_APPROVED",
      );
    });
    it("is allowed unreviewed only when auto-send is explicitly enabled", () => {
      expect(decideSend(ok("FOLLOWUP", { hasHumanApproval: false, followUpAutoSendEnabled: true })).allowed).toBe(true);
    });
    it("is allowed with a human approval even when auto-send is off", () => {
      expect(decideSend(ok("FOLLOWUP", { hasHumanApproval: true, followUpAutoSendEnabled: false })).allowed).toBe(true);
    });
  });

  it.each<SendKind>(["OUTREACH", "FOLLOWUP"])("blocks %s when sender identity/address is not configured", (kind) => {
    expect(blockedCode(ok(kind, { complianceConfigured: false, followUpAutoSendEnabled: true }))).toBe(
      "COMPLIANCE_NOT_CONFIGURED",
    );
  });

  describe("rule precedence", () => {
    it("suppression outranks everything else", () => {
      const f = ok("OUTREACH", {
        recipientValid: true,
        suppression: { reason: "COMPLAINT", scope: "email", value: "x@y.com" },
        companyUnsubscribed: true,
        hasHumanApproval: false,
        complianceConfigured: false,
      });
      expect(blockedCode(f)).toBe("SUPPRESSED");
    });
    it("a missing approval is reported before missing compliance config", () => {
      expect(blockedCode(ok("OUTREACH", { hasHumanApproval: false, complianceConfigured: false }))).toBe("NOT_APPROVED");
    });
  });
});
