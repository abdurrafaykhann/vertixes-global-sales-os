import { describe, expect, it } from "vitest";
import { decideSend, type CampaignFacts, type GateFacts, type SendKind } from "./send-gate";

const base = (kind: SendKind, over: Partial<GateFacts> = {}): GateFacts => ({
  kind,
  recipientValid: true,
  suppression: null,
  companyUnsubscribed: false,
  hasHumanApproval: true,
  followUpAutoSendEnabled: false,
  complianceConfigured: true,
  ...over,
});
const live: CampaignFacts = { status: "ACTIVE", withinWindow: true, capRemaining: 5 };
const code = (f: GateFacts) => {
  const d = decideSend(f);
  return d.allowed ? null : d.code;
};

describe("SendGate: campaign rules", () => {
  it("allows an approved message from an active campaign, inside its window, with cap to spare", () => {
    expect(decideSend(base("OUTREACH", { campaign: live })).allowed).toBe(true);
    expect(decideSend(base("FOLLOWUP", { campaign: live })).allowed).toBe(true);
  });

  it.each(["DRAFT", "PAUSED", "COMPLETED"] as const)("blocks a %s campaign", (status) => {
    expect(code(base("OUTREACH", { campaign: { ...live, status } }))).toBe("CAMPAIGN_NOT_ACTIVE");
  });

  it("blocks outside the sending window, and says it will go when the window opens", () => {
    const d = decideSend(base("OUTREACH", { campaign: { ...live, withinWindow: false } }));
    expect(d).toMatchObject({ allowed: false, code: "OUTSIDE_SEND_WINDOW" });
    expect(!d.allowed && d.reason).toContain("window opens");
  });

  it("blocks when the daily cap is used up", () => {
    expect(code(base("FOLLOWUP", { campaign: { ...live, capRemaining: 0 } }))).toBe("CAMPAIGN_CAP_REACHED");
  });

  it("a message that is not part of a campaign is not subject to campaign rules", () => {
    expect(decideSend(base("OUTREACH", { campaign: null })).allowed).toBe(true);
  });

  it("a REPLY to someone who wrote to us ignores campaign state", () => {
    expect(decideSend(base("REPLY", { campaign: { status: "PAUSED", withinWindow: false, capRemaining: 0 } })).allowed).toBe(true);
  });
});

describe("SendGate: kill switch", () => {
  it.each<SendKind>(["OUTREACH", "FOLLOWUP"])("stops %s completely, even when approved and everything else is fine", (kind) => {
    expect(code(base(kind, { killSwitch: true, campaign: live }))).toBe("KILL_SWITCH");
  });

  it("does not stop a REPLY", () => {
    expect(decideSend(base("REPLY", { killSwitch: true })).allowed).toBe(true);
  });

  it("off (or absent) changes nothing", () => {
    expect(decideSend(base("OUTREACH", { killSwitch: false })).allowed).toBe(true);
    expect(decideSend(base("OUTREACH")).allowed).toBe(true);
  });
});

describe("SendGate: ordering (the most fundamental refusal is the one reported)", () => {
  it("an invalid recipient beats the kill switch", () => {
    expect(code(base("OUTREACH", { recipientValid: false, killSwitch: true }))).toBe("INVALID_RECIPIENT");
  });
  it("the kill switch beats suppression and campaign state", () => {
    expect(
      code(base("OUTREACH", { killSwitch: true, suppression: { reason: "MANUAL", scope: "email", value: "a@b.com" }, campaign: { ...live, status: "PAUSED" } })),
    ).toBe("KILL_SWITCH");
  });
  it("suppression and unsubscribe beat campaign rules", () => {
    expect(code(base("OUTREACH", { companyUnsubscribed: true, campaign: { ...live, status: "PAUSED" } }))).toBe("COMPANY_UNSUBSCRIBED");
  });
  it("missing approval beats the window: nothing is sendable without a person's approval, ever", () => {
    expect(code(base("OUTREACH", { hasHumanApproval: false, campaign: { ...live, withinWindow: false } }))).toBe("NOT_APPROVED");
  });
  it("missing compliance beats the window", () => {
    expect(code(base("OUTREACH", { complianceConfigured: false, campaign: { ...live, withinWindow: false } }))).toBe("COMPLIANCE_NOT_CONFIGURED");
  });
  it("status beats window beats cap", () => {
    expect(code(base("OUTREACH", { campaign: { status: "PAUSED", withinWindow: false, capRemaining: 0 } }))).toBe("CAMPAIGN_NOT_ACTIVE");
    expect(code(base("OUTREACH", { campaign: { status: "ACTIVE", withinWindow: false, capRemaining: 0 } }))).toBe("OUTSIDE_SEND_WINDOW");
  });
});
