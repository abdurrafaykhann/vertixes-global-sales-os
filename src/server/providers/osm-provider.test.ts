import { describe, expect, it } from "vitest";
import {
  OsmLeadProvider,
  OsmLocationNotFoundError,
  OsmLocationTooLargeError,
  OsmServiceError,
  OsmUnsupportedIndustryError,
} from "./osm-provider";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const AUSTIN_BBOX = { boundingbox: ["30.0986", "30.5167", "-97.9383", "-97.5614"] }; // Nominatim order: S, N, W, E

/** A fake network. Routes by URL and records every call. */
function fakeNetwork(handlers: { geocode?: () => Response; overpass?: (host: string) => Response }) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.includes("nominatim")) return (handlers.geocode ?? (() => json([AUSTIN_BBOX])))();
    return (handlers.overpass ?? (() => json({ elements: [] })))(new URL(url).host);
  }) as typeof fetch;
  return { fetchImpl, calls };
}

describe("OsmLeadProvider", () => {
  it("geocodes, queries a bounding box, and returns only literal OSM data with its source link", async () => {
    const { fetchImpl, calls } = fakeNetwork({
      overpass: () =>
        json({
          elements: [
            { type: "node", id: 11, tags: { name: "Smiles by Dentistry", website: "https://smiles.example", phone: "+1 512 555 0100", amenity: "dentist" } },
            { type: "way", id: 12, tags: { name: "Omni Dental Group", website: "omnidental.example", email: "front@omnidental.example" } },
            { type: "node", id: 13, tags: { amenity: "dentist" } }, // no name -> dropped
          ],
        }),
    });
    const results = await new OsmLeadProvider(fetchImpl).search({ industry: "Dental practice", location: "Austin, TX", limit: 10 });

    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({
      company: { name: "Smiles by Dentistry", website: "https://smiles.example/", industry: "Dental practice", source: "OpenStreetMap" },
      contact: { phone: "+1 512 555 0100" },
      sourceUrl: "https://www.openstreetmap.org/node/11",
    });
    expect(results[1].contact).toMatchObject({ email: "front@omnidental.example" });
    expect(results[1].sourceUrl).toBe("https://www.openstreetmap.org/way/12");

    // Politeness + correctness of the requests it actually made.
    const geocode = calls.find((c) => c.url.includes("nominatim"))!;
    expect(new Headers(geocode.init?.headers).get("user-agent")).toMatch(/VertixesGlobalResearchBot/);
    const overpass = calls.find((c) => !c.url.includes("nominatim"))!;
    expect(overpass.init?.method).toBe("POST");
    expect(String(overpass.init?.body)).toContain(encodeURIComponent('"amenity"="dentist"'));
    expect(String(overpass.init?.body)).toContain(encodeURIComponent("30.0986,-97.9383,30.5167,-97.5614")); // the geocoded bbox
  });

  it("refuses an industry it has no OSM category for, without making any request", async () => {
    const { fetchImpl, calls } = fakeNetwork({});
    await expect(new OsmLeadProvider(fetchImpl).search({ industry: "Quantum necromancy", location: "Austin", limit: 5 })).rejects.toBeInstanceOf(
      OsmUnsupportedIndustryError,
    );
    expect(calls).toHaveLength(0);
  });

  it("reports an unknown location clearly", async () => {
    const { fetchImpl } = fakeNetwork({ geocode: () => json([]) });
    await expect(new OsmLeadProvider(fetchImpl).search({ industry: "Dentists", location: "Zzzzville", limit: 5 })).rejects.toBeInstanceOf(
      OsmLocationNotFoundError,
    );
  });

  it("refuses a country-sized area instead of hammering the public server", async () => {
    const { fetchImpl, calls } = fakeNetwork({ geocode: () => json([{ boundingbox: ["24", "49", "-125", "-66"] }]) });
    await expect(new OsmLeadProvider(fetchImpl).search({ industry: "Dentists", location: "United States", limit: 5 })).rejects.toBeInstanceOf(
      OsmLocationTooLargeError,
    );
    expect(calls.filter((c) => !c.url.includes("nominatim"))).toHaveLength(0); // never reached Overpass
  });

  it("falls over to the next Overpass mirror when the first is busy", async () => {
    const hosts: string[] = [];
    const { fetchImpl } = fakeNetwork({
      overpass: (host) => {
        hosts.push(host);
        return hosts.length === 1 ? json({ error: "busy" }, 429) : json({ elements: [{ type: "node", id: 1, tags: { name: "Late But Fine", website: "https://ok.example" } }] });
      },
    });
    const results = await new OsmLeadProvider(fetchImpl).search({ industry: "Dentists", location: "Austin", limit: 5 });
    expect(results.map((r) => r.company.name)).toEqual(["Late But Fine"]);
    expect(hosts).toHaveLength(2);
    expect(hosts[0]).not.toBe(hosts[1]);
  });

  it("says so when every mirror fails (no silent empty result)", async () => {
    const { fetchImpl } = fakeNetwork({ overpass: () => json({ error: "down" }, 504) });
    await expect(new OsmLeadProvider(fetchImpl).search({ industry: "Dentists", location: "Austin", limit: 5 })).rejects.toBeInstanceOf(OsmServiceError);
  });

  it("returns an empty list (not an error) when the area simply has no matches", async () => {
    const { fetchImpl } = fakeNetwork({ overpass: () => json({ elements: [] }) });
    expect(await new OsmLeadProvider(fetchImpl).search({ industry: "Dentists", location: "Austin", limit: 5 })).toEqual([]);
  });

  it("is always configured (free, keyless)", () => {
    expect(new OsmLeadProvider().isConfigured()).toBe(true);
  });
});
