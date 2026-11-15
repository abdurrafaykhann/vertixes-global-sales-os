import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  appendFooter,
  buildFooter,
  buildListUnsubscribeHeaders,
  buildUnsubscribeUrl,
  createUnsubscribeToken,
  getComplianceConfig,
  isComplianceConfigured,
  parseUnsubscribeToken,
} from "./compliance";

const original = process.env.AUTH_SECRET;
beforeEach(() => {
  process.env.AUTH_SECRET = "unit-test-secret";
});
afterEach(() => {
  if (original === undefined) delete process.env.AUTH_SECRET;
  else process.env.AUTH_SECRET = original;
});

describe("compliance config + footer", () => {
  it("is unconfigured unless BOTH identity and address are set (never invents values)", () => {
    expect(isComplianceConfigured(getComplianceConfig({}))).toBe(false);
    expect(isComplianceConfigured(getComplianceConfig({ COMPLIANCE_SENDER_NAME: "Acme" }))).toBe(false);
    expect(isComplianceConfigured(getComplianceConfig({ COMPLIANCE_POSTAL_ADDRESS: "1 Main St" }))).toBe(false);
    expect(isComplianceConfigured(getComplianceConfig({ COMPLIANCE_SENDER_NAME: "  ", COMPLIANCE_POSTAL_ADDRESS: "x" }))).toBe(false);
    expect(
      isComplianceConfigured(getComplianceConfig({ COMPLIANCE_SENDER_NAME: "Acme", COMPLIANCE_POSTAL_ADDRESS: "1 Main St" })),
    ).toBe(true);
  });

  it("refuses to build a footer without configuration", () => {
    expect(() => buildFooter(getComplianceConfig({}), "https://x/u")).toThrow();
  });

  it("builds a footer with identity, address lines and the unsubscribe link", () => {
    const footer = buildFooter(
      getComplianceConfig({ COMPLIANCE_SENDER_NAME: "Acme Ltd", COMPLIANCE_POSTAL_ADDRESS: "1 Main St\\nSpringfield 12345" }),
      "https://app.test/api/unsubscribe?t=abc",
    );
    expect(footer).toContain("Acme Ltd");
    expect(footer).toContain("1 Main St");
    expect(footer).toContain("Springfield 12345");
    expect(footer).toContain("Unsubscribe: https://app.test/api/unsubscribe?t=abc");
  });

  it("appendFooter is idempotent", () => {
    const footer = buildFooter(
      getComplianceConfig({ COMPLIANCE_SENDER_NAME: "A", COMPLIANCE_POSTAL_ADDRESS: "B" }),
      "https://app.test/u",
    );
    const once = appendFooter("Hello there.", footer);
    expect(appendFooter(once, footer)).toBe(once);
    expect(once.startsWith("Hello there.")).toBe(true);
  });
});

describe("unsubscribe tokens", () => {
  it("round-trips and normalises the address", () => {
    const token = createUnsubscribeToken("  Jane.Doe@Example.COM ");
    expect(parseUnsubscribeToken(token)).toBe("jane.doe@example.com");
  });

  it("rejects missing, malformed, truncated and tampered tokens", () => {
    const token = createUnsubscribeToken("a@b.com");
    expect(parseUnsubscribeToken(null)).toBeNull();
    expect(parseUnsubscribeToken("")).toBeNull();
    expect(parseUnsubscribeToken("nodot")).toBeNull();
    expect(parseUnsubscribeToken(".sig")).toBeNull();
    expect(parseUnsubscribeToken(token.slice(0, -2))).toBeNull();
    expect(parseUnsubscribeToken(token.replace(/.$/, (c) => (c === "0" ? "1" : "0")))).toBeNull();
  });

  it("cannot be re-targeted at another address (swapping the payload invalidates it)", () => {
    const [, sig] = createUnsubscribeToken("victim@example.com").split(".");
    const forged = `${Buffer.from("someone-else@example.com").toString("base64url")}.${sig}`;
    expect(parseUnsubscribeToken(forged)).toBeNull();
  });

  it("a token minted under a different secret is rejected", () => {
    const token = createUnsubscribeToken("a@b.com");
    process.env.AUTH_SECRET = "a-different-secret";
    expect(parseUnsubscribeToken(token)).toBeNull();
  });

  it("fails closed when AUTH_SECRET is unset", () => {
    const token = createUnsubscribeToken("a@b.com");
    delete process.env.AUTH_SECRET;
    expect(parseUnsubscribeToken(token)).toBeNull();
  });

  it("builds a URL and RFC 8058 headers", () => {
    const url = buildUnsubscribeUrl("a@b.com", "https://app.test");
    expect(url.startsWith("https://app.test/api/unsubscribe?t=")).toBe(true);
    expect(buildListUnsubscribeHeaders(url)).toEqual({
      "List-Unsubscribe": `<${url}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    });
  });
});
