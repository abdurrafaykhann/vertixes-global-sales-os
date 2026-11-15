import { describe, expect, it } from "vitest";
import {
  defaultDescriptor,
  inferredDescriptor,
  scrapedDescriptor,
  shouldReplace,
  unavailableDescriptor,
} from "./provenance";

describe("descriptors", () => {
  it("data from a lead source is never VERIFIED by default", () => {
    for (const t of ["MANUAL", "CSV", "N8N"] as const) {
      expect(defaultDescriptor(t, "x").status).toBe("UNVERIFIED");
    }
    expect(defaultDescriptor("MANUAL").method).toBe("USER_ENTERED");
    expect(defaultDescriptor("CSV", "leads.csv")).toMatchObject({ method: "CSV_IMPORT", sourceName: "leads.csv" });
    expect(defaultDescriptor("N8N", "osm")).toMatchObject({ method: "PROVIDER_DATA", sourceName: "osm" });
  });

  it("a literal on-page value is VERIFIED and carries its URL", () => {
    expect(scrapedDescriptor("https://acme.com/contact")).toEqual({
      method: "WEBSITE_SCRAPE",
      status: "VERIFIED",
      sourceUrl: "https://acme.com/contact",
    });
  });

  it("'looked, not found' is UNAVAILABLE and distinct from unverified", () => {
    const d = unavailableDescriptor("https://acme.com/", "no mailto");
    expect(d.status).toBe("UNAVAILABLE");
    expect(d.status).not.toBe("UNVERIFIED");
  });

  it("AI inference is always UNVERIFIED, never VERIFIED", () => {
    expect(inferredDescriptor("from title")).toMatchObject({ method: "AI_INFERRED", status: "UNVERIFIED" });
  });
});

describe("shouldReplace", () => {
  it("stores the first observation", () => {
    expect(shouldReplace(null, { status: "UNVERIFIED", value: "a@b.com" })).toBe(true);
    expect(shouldReplace(null, { status: "UNAVAILABLE", value: null })).toBe(true);
  });

  it("'not found this time' never erases a known value", () => {
    expect(shouldReplace({ status: "VERIFIED", value: "a@b.com" }, { status: "UNAVAILABLE", value: null })).toBe(false);
    expect(shouldReplace({ status: "UNVERIFIED", value: "a@b.com" }, { status: "UNAVAILABLE", value: null })).toBe(false);
  });

  it("'not found' may replace an earlier 'not found'", () => {
    expect(shouldReplace({ status: "UNAVAILABLE", value: null }, { status: "UNAVAILABLE", value: null })).toBe(true);
  });

  it("an unverified restatement never downgrades a verified fact with the same value", () => {
    expect(shouldReplace({ status: "VERIFIED", value: "a@b.com" }, { status: "UNVERIFIED", value: "a@b.com" })).toBe(false);
  });

  it("a different value or a stronger status does replace", () => {
    expect(shouldReplace({ status: "VERIFIED", value: "a@b.com" }, { status: "UNVERIFIED", value: "c@d.com" })).toBe(true);
    expect(shouldReplace({ status: "UNVERIFIED", value: "a@b.com" }, { status: "VERIFIED", value: "a@b.com" })).toBe(true);
    expect(shouldReplace({ status: "UNAVAILABLE", value: null }, { status: "UNVERIFIED", value: "a@b.com" })).toBe(true);
  });
});
