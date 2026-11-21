import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { decideSend, type GateFacts, type SendKind } from "./send-gate";

const ok = (kind: SendKind, over: Partial<GateFacts> = {}): GateFacts => ({
  kind,
  recipientValid: true,
  suppression: null,
  companyUnsubscribed: false,
  hasHumanApproval: true,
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
    });
    expect(blockedCode(f)).toBe("SUPPRESSED");
  });

  it("reports a domain-level suppression distinctly", () => {
    const d = decideSend(ok("OUTREACH", { suppression: { reason: "MANUAL", scope: "domain", value: "b.com" } }));
    expect(d.allowed).toBe(false);
    if (!d.allowed) expect(d.reason).toMatch(/domain/);
  });

  it.each<SendKind>(["OUTREACH", "REPLY", "FOLLOWUP"])("blocks when the company has unsubscribed (%s)", (kind) => {
    expect(blockedCode(ok(kind, { companyUnsubscribed: true }))).toBe(
      "COMPANY_UNSUBSCRIBED",
    );
  });

  it.each<SendKind>(["OUTREACH", "REPLY", "FOLLOWUP"])("requires a person's approval for %s", (kind) => {
    expect(blockedCode(ok(kind, { hasHumanApproval: false }))).toBe("NOT_APPROVED");
  });

  describe("unreviewed mail is structurally impossible (audit F-01)", () => {
    // Exhaustively try every combination of every other fact: with no human approval, NOTHING is allowed,
    // for any kind of message. There is no flag, setting or caller that relaxes this.
    const bools = [true, false];
    const suppressions = [null, { reason: "MANUAL" as const, scope: "email" as const, value: "a@b.com" }];
    const campaigns = [null, { status: "ACTIVE" as const, withinWindow: true, capRemaining: 10 }];
    it("no combination of other facts lets an unapproved message through", () => {
      let checked = 0;
      for (const kind of ["OUTREACH", "REPLY", "FOLLOWUP"] as const)
        for (const recipientValid of bools)
          for (const companyUnsubscribed of bools)
            for (const complianceConfigured of bools)
              for (const killSwitch of bools)
                for (const suppression of suppressions)
                  for (const campaign of campaigns) {
                    const d = decideSend({ kind, recipientValid, suppression, companyUnsubscribed, hasHumanApproval: false, complianceConfigured, killSwitch, campaign });
                    expect(d.allowed).toBe(false);
                    checked++;
                  }
      expect(checked).toBe(3 * 2 * 2 * 2 * 2 * 2 * 2);
    });
    it("the only way through is an approval, and then every other rule still applies", () => {
      expect(decideSend(ok("FOLLOWUP", { hasHumanApproval: true })).allowed).toBe(true);
      expect(blockedCode(ok("FOLLOWUP", { hasHumanApproval: true, complianceConfigured: false }))).toBe("COMPLIANCE_NOT_CONFIGURED");
    });
    it("the old unreviewed-auto-send switch no longer exists anywhere in the source", () => {
      const root = path.resolve(__dirname, "..", "..");
      const hits: string[] = [];
      const walk = (dir: string) => {
        for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
          const p = path.join(dir, e.name);
          if (e.isDirectory()) walk(p);
          else if (/\.(ts|tsx)$/.test(e.name) && !e.name.endsWith("send-gate.test.ts") && /FOLLOWUP_AUTOSEND|isFollowUpAutoSendEnabled|followUpAutoSendEnabled/.test(fs.readFileSync(p, "utf8"))) hits.push(path.relative(root, p));
        }
      };
      walk(root);
      expect(hits).toEqual([]);
    });
  });

  it.each<SendKind>(["OUTREACH", "FOLLOWUP"])("blocks %s when sender identity/address is not configured", (kind) => {
    expect(blockedCode(ok(kind, { complianceConfigured: false }))).toBe(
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
