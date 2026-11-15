import { describe, expect, it } from "vitest";
import { describeFact, type FactLike } from "./provenance-label";

const fact = (over: Partial<FactLike>): FactLike => ({
  status: "UNVERIFIED",
  method: "CSV_IMPORT",
  sourceUrl: null,
  sourceName: null,
  ...over,
});

describe("describeFact", () => {
  it("never presents missing provenance as a fact", () => {
    expect(describeFact(null)).toEqual({ tone: "unknown", label: "Source not recorded", href: null });
  });

  it("labels a verified website value and links to its source", () => {
    expect(describeFact(fact({ status: "VERIFIED", method: "WEBSITE_SCRAPE", sourceUrl: "https://acme.com/contact" }))).toEqual({
      tone: "verified",
      label: "Verified from company website",
      href: "https://acme.com/contact",
    });
  });

  it("labels unverified data with its origin, never as verified", () => {
    const l = describeFact(fact({ method: "CSV_IMPORT", sourceName: "leads.csv" }));
    expect(l.tone).toBe("unverified");
    expect(l.label).toBe("Unverified · from CSV import (leads.csv)");
    expect(l.label).not.toMatch(/^Verified/);
  });

  it("distinguishes 'searched, not found' from unverified", () => {
    expect(describeFact(fact({ status: "UNAVAILABLE", method: "WEBSITE_SCRAPE" })).tone).toBe("unavailable");
  });

  it("marks AI inference as unverified", () => {
    expect(describeFact(fact({ method: "AI_INFERRED" })).label).toBe("Unverified · AI-inferred");
  });

  it("only ever links http(s) URLs", () => {
    expect(describeFact(fact({ status: "VERIFIED", method: "WEBSITE_SCRAPE", sourceUrl: "javascript:alert(1)" })).href).toBeNull();
    expect(describeFact(fact({ status: "VERIFIED", method: "WEBSITE_SCRAPE", sourceUrl: "not a url" })).href).toBeNull();
    expect(describeFact(fact({ status: "VERIFIED", method: "WEBSITE_SCRAPE", sourceUrl: "http://x.test/a" })).href).toBe("http://x.test/a");
  });
});
