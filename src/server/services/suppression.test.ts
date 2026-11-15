import { describe, expect, it } from "vitest";
import { findSuppressionMatch } from "./suppression";

const entries = [
  { email: "jane@acme.com", domain: null, reason: "UNSUBSCRIBED" as const },
  { email: null, domain: "blocked.org", reason: "MANUAL" as const },
];

describe("findSuppressionMatch", () => {
  it("matches an exact address, case/whitespace-insensitively", () => {
    expect(findSuppressionMatch("  Jane@ACME.com ", entries)).toMatchObject({ scope: "email", reason: "UNSUBSCRIBED" });
  });

  it("does not match a different address at the same domain", () => {
    expect(findSuppressionMatch("bob@acme.com", entries)).toBeNull();
  });

  it("matches anyone at a suppressed domain, including subdomains", () => {
    expect(findSuppressionMatch("x@blocked.org", entries)).toMatchObject({ scope: "domain" });
    expect(findSuppressionMatch("x@mail.blocked.org", entries)).toMatchObject({ scope: "domain" });
  });

  it("does not treat a look-alike domain as a match", () => {
    expect(findSuppressionMatch("x@notblocked.org", entries)).toBeNull();
    expect(findSuppressionMatch("x@blocked.org.evil.com", entries)).toBeNull();
  });

  it("returns null for invalid input or an empty list", () => {
    expect(findSuppressionMatch("not-an-email", entries)).toBeNull();
    expect(findSuppressionMatch("", entries)).toBeNull();
    expect(findSuppressionMatch("jane@acme.com", [])).toBeNull();
  });
});
