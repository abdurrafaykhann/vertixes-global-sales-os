import { describe, expect, it } from "vitest";
import type { LeadProvider, LeadSearchResult } from "@/server/providers/lead-provider";
import { OsmUnsupportedIndustryError } from "@/server/providers/osm-provider";
import { isPermanentDiscoveryError, searchProviders, toCandidate } from "./discovery-runner";

const target = { industry: "dentist", location: "Leeds", numberOfLeads: 5 };

function provider(name: string, impl: () => Promise<LeadSearchResult[]>): LeadProvider {
  return { name, isConfigured: () => true, search: impl } as unknown as LeadProvider;
}

const hit: LeadSearchResult = {
  company: { name: "Smile Dental", website: "https://smile.example", location: "1 High St", industry: "dentist", source: "OpenStreetMap", technologies: [] },
  contact: { phone: "+44 113 000 0000" },
  sourceUrl: "https://www.openstreetmap.org/node/1",
} as LeadSearchResult;

describe("searchProviders", () => {
  it("returns the first provider that has results, with source links preserved", async () => {
    const out = await searchProviders(target, [provider("a", async () => [hit]), provider("b", async () => { throw new Error("unused"); })]);
    expect(out.provider).toBe("a");
    expect(out.candidates[0].sourceRecordId).toBe("https://www.openstreetmap.org/node/1");
    expect(out.candidates[0].sourceProvider).toBe("a");
  });

  it("falls through when a provider errors, and records a note", async () => {
    const out = await searchProviders(target, [provider("g", async () => { throw new Error("quota"); }), provider("osm", async () => [hit])]);
    expect(out.provider).toBe("osm");
    expect(out.notes.join(" ")).toContain("g failed: quota");
  });

  it("raises the last error when every provider fails", async () => {
    await expect(
      searchProviders(target, [provider("g", async () => { throw new Error("one"); }), provider("osm", async () => { throw new Error("two"); })]),
    ).rejects.toThrow("two");
  });

  it("treats 'searched fine, found nothing' as an empty result, not an error", async () => {
    const out = await searchProviders(target, [provider("osm", async () => [])]);
    expect(out.candidates).toEqual([]);
  });

  it("stops immediately on a permanent, user-fixable error", async () => {
    let second = false;
    const p = [
      provider("osm", async () => { throw new OsmUnsupportedIndustryError("zzz"); }),
      provider("other", async () => { second = true; return [hit]; }),
    ];
    await expect(searchProviders(target, p)).rejects.toBeInstanceOf(OsmUnsupportedIndustryError);
    expect(second).toBe(false);
  });
});

describe("helpers", () => {
  it("classifies permanent errors", () => {
    expect(isPermanentDiscoveryError(new Error("boom"))).toBe(false);
  });
  it("maps a result to a candidate without inventing fields", () => {
    const c = toCandidate(hit, "osm", "dentist");
    expect(c.email).toBeNull();
    expect(c.phone).toBe("+44 113 000 0000");
    expect(c.website).toBe("https://smile.example");
  });
});
