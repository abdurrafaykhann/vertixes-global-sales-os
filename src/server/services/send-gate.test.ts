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

describe("demo records are never emailed", () => {
  it.each<SendKind>(["OUTREACH", "REPLY", "FOLLOWUP"])("blocks %s to a demo company even when approved, compliant and unsuppressed", (kind) => {
    expect(blockedCode(ok(kind, { demoRecord: true }))).toBe("DEMO_RECORD");
  });
  it("a non-demo (or unspecified) company is unaffected", () => {
    expect(decideSend(ok("OUTREACH", { demoRecord: false })).allowed).toBe(true);
    expect(decideSend(ok("OUTREACH")).allowed).toBe(true);
  });
  it("an invalid recipient is still reported as invalid first", () => {
    expect(blockedCode(ok("OUTREACH", { recipientValid: false, demoRecord: true }))).toBe("INVALID_RECIPIENT");
  });
});

// The demo-record rule (and the company-unsubscribe rule) can only protect a send whose caller says which
// company it is for. This fails if a new caller of the gate leaves `companyId` out.
describe("every caller of the gate says which company the mail is for", () => {
  const root = path.join(process.cwd(), "src");
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const n of fs.readdirSync(dir)) {
      const p = path.join(dir, n);
      if (fs.statSync(p).isDirectory()) walk(p);
      else if (/\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n) && n !== "send-gate.ts") files.push(p);
    }
  };
  walk(root);

  it("each call to sendViaGate, evaluateGate or assertCanSend passes companyId (directly or via a request object that does)", () => {
    const offenders: string[] = [];
    let checked = 0;
    for (const f of files) {
      const src = fs.readFileSync(f, "utf8");
      for (const m of src.matchAll(/\b(sendViaGate|evaluateGate|assertCanSend)\(\s*(\{|[a-zA-Z_]+\s*\))/g)) {
        if (m[2] !== "{") continue; // a request object built elsewhere; its construction is checked below
        checked++;
        const window = src.slice(m.index!, m.index! + 500);
        if (!/companyId/.test(window)) offenders.push(`${path.relative(root, f)}: ${m[1]}(`);
      }
      // A request object assigned to `req` before the call must also carry companyId.
      for (const m of src.matchAll(/const req = \{([\s\S]{0,400}?)\};/g)) {
        if (/kind:\s*"(OUTREACH|FOLLOWUP|REPLY)"/.test(m[1]) && !/companyId/.test(m[1])) offenders.push(`${path.relative(root, f)}: request object`);
      }
    }
    expect(checked).toBeGreaterThanOrEqual(3); // the scan really found the call sites
    expect(offenders).toEqual([]);
  });
});

describe("nothing but the gate can send mail", () => {
  it("no file outside send-gate.ts and the provider implementations calls a mail provider's send()", () => {
    const root = path.join(process.cwd(), "src");
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const n of fs.readdirSync(dir)) {
        const p = path.join(dir, n);
        if (fs.statSync(p).isDirectory()) {
          if (p.includes(`${path.sep}providers`)) continue;
          walk(p);
        } else if (/\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n) && n !== "send-gate.ts" && !p.includes(`${path.sep}test${path.sep}`)) {
          if (/\.send\(/.test(fs.readFileSync(p, "utf8"))) offenders.push(path.relative(root, p));
        }
      }
    };
    walk(root);
    expect(offenders).toEqual([]);
  });
});

describe("the demo site never sends", () => {
  it.each<SendKind>(["OUTREACH", "REPLY", "FOLLOWUP"])("blocks %s on the demo site even when approved, compliant and unsuppressed", (kind) => {
    expect(blockedCode(ok(kind, { demoSite: true }))).toBe("DEMO_SITE");
  });
  it("is off unless the facts say so", () => {
    expect(decideSend(ok("OUTREACH", { demoSite: false })).allowed).toBe(true);
    expect(decideSend(ok("OUTREACH")).allowed).toBe(true);
  });
});
