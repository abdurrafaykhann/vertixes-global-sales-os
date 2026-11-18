import { describe, expect, it } from "vitest";
import { OSM_CATEGORY_RULES, resolveOsmFilters } from "./categories";
import { bboxTooLarge, buildOverpassQuery, normalizeElement, normalizeElements, type OverpassElement } from "./overpass";

describe("resolveOsmFilters", () => {
  const ids = (industry: string) => resolveOsmFilters(industry)?.map((f) => `${f.key}=${f.value}`);

  it("maps common industries to their OSM tags", () => {
    expect(ids("Dental practice")).toEqual(["amenity=dentist"]);
    expect(ids("Dentists")).toEqual(["amenity=dentist"]);
    expect(ids("Law firm")).toEqual(["office=lawyer"]);
    expect(ids("Plumbing contractor")).toContain("craft=plumber");
    expect(ids("Real estate agency")).toEqual(["office=estate_agent"]);
    expect(ids("Fitness & wellness")).toEqual(["leisure=fitness_centre", "shop=massage"]);
  });

  it("is case-insensitive and unions several matching categories without duplicates", () => {
    const healthcare = ids("HEALTHCARE")!;
    expect(healthcare).toEqual(["amenity=clinic", "amenity=doctors", "amenity=dentist"]);
    expect(new Set(healthcare).size).toBe(healthcare.length);
  });

  it("uses word-prefix matching, so a keyword inside another word does not match", () => {
    expect(ids("outlaw biker bar")).toBeUndefined(); // "law" inside "outlaw"
    expect(ids("Bar & Grill")).toBeUndefined();
  });

  it("returns null for an unknown or empty industry instead of guessing", () => {
    expect(resolveOsmFilters("Quantum necromancy")).toBeNull();
    expect(resolveOsmFilters("   ")).toBeNull();
    expect(resolveOsmFilters("")).toBeNull();
  });

  it("every rule has a label, keywords and at least one filter with non-empty key/value", () => {
    for (const rule of OSM_CATEGORY_RULES) {
      expect(rule.label.length).toBeGreaterThan(0);
      expect(rule.keywords.length).toBeGreaterThan(0);
      expect(rule.filters.length).toBeGreaterThan(0);
      for (const f of rule.filters) {
        expect(f.key).toMatch(/^[a-z_]+$/);
        expect(f.value).toMatch(/^[a-z_]+$/);
      }
    }
  });
});

describe("buildOverpassQuery", () => {
  const bbox = { south: 30.1, west: -97.9, north: 30.5, east: -97.5 };

  it("builds a bounded JSON query that requires a website by default usage", () => {
    const q = buildOverpassQuery({ filters: [{ key: "amenity", value: "dentist" }], bbox, limit: 10, requireWebsite: true });
    expect(q).toContain("[out:json]");
    expect(q).toContain('nwr["amenity"="dentist"]["website"](30.1,-97.9,30.5,-97.5);');
    expect(q).toContain('nwr["amenity"="dentist"]["contact:website"](30.1,-97.9,30.5,-97.5);');
    expect(q).toContain("out tags center 30;"); // limit * 3
  });

  it("omits the website requirement when asked", () => {
    const q = buildOverpassQuery({ filters: [{ key: "craft", value: "plumber" }], bbox, limit: 5, requireWebsite: false });
    expect(q).toContain('nwr["craft"="plumber"](30.1,-97.9,30.5,-97.5);');
    expect(q).not.toContain('["website"]');
  });

  it("caps how many elements it asks for and escapes quotes in filter values", () => {
    const big = buildOverpassQuery({ filters: [{ key: "a", value: 'x"y' }], bbox, limit: 10_000, requireWebsite: false });
    expect(big).toContain("out tags center 150;");
    expect(big).toContain('"x\\"y"');
    const small = buildOverpassQuery({ filters: [{ key: "a", value: "b" }], bbox, limit: 1, requireWebsite: false });
    expect(small).toContain("out tags center 20;");
  });
});

describe("bboxTooLarge", () => {
  it("accepts a city and refuses a country", () => {
    expect(bboxTooLarge({ south: 30.1, west: -97.9, north: 30.5, east: -97.5 })).toBe(false);
    expect(bboxTooLarge({ south: 24, west: -125, north: 49, east: -66 })).toBe(true);
  });
});

const el = (id: number, tags: Record<string, string>, type: OverpassElement["type"] = "node"): OverpassElement => ({ type, id, tags });

describe("normalizeElement", () => {
  it("returns literal tag values and links back to the OSM object", () => {
    const c = normalizeElement(
      el(42, {
        name: "Acme Dental",
        website: "acmedental.example",
        phone: "+1 512 555 0100; +1 512 555 0101",
        email: "Hello@AcmeDental.example",
        "addr:housenumber": "130",
        "addr:street": "Brodie Lane",
        "addr:city": "Austin",
        "addr:postcode": "78745",
      }),
    );
    expect(c).toEqual({
      name: "Acme Dental",
      website: "https://acmedental.example/",
      phone: "+1 512 555 0100",
      email: "hello@acmedental.example",
      address: "130 Brodie Lane, Austin, 78745",
      osmUrl: "https://www.openstreetmap.org/node/42",
    });
  });

  it("falls back to contact:* tags", () => {
    const c = normalizeElement(el(1, { name: "X", "contact:website": "https://x.example", "contact:phone": "123", "contact:email": "a@x.example" }, "way"));
    expect(c).toMatchObject({ website: "https://x.example/", phone: "123", email: "a@x.example", osmUrl: "https://www.openstreetmap.org/way/1" });
  });

  it("never invents a name: an element without one is dropped", () => {
    expect(normalizeElement(el(1, { amenity: "dentist" }))).toBeNull();
    expect(normalizeElement(el(2, { name: "   " }))).toBeNull();
  });

  it("drops an invalid email or an unusable website instead of keeping garbage", () => {
    const c = normalizeElement(el(3, { name: "Y", email: "not-an-email", website: "localhost" }));
    expect(c?.email).toBeUndefined();
    expect(c?.website).toBeUndefined();
  });

  it("omits optional fields that are absent (no fabricated blanks)", () => {
    expect(normalizeElement(el(4, { name: "Only A Name" }))).toEqual({
      name: "Only A Name",
      website: undefined,
      phone: undefined,
      email: undefined,
      address: undefined,
      osmUrl: "https://www.openstreetmap.org/node/4",
    });
  });
});

describe("normalizeElements", () => {
  it("de-duplicates the same business listed twice and respects the limit", () => {
    const out = normalizeElements(
      [
        el(1, { name: "Smiles", website: "https://smiles.example" }),
        el(2, { name: "SMILES", website: "https://www.smiles.example/" }), // same name + same domain
        el(3, { name: "Smiles", website: "https://other.example" }), // same name, different site: kept
        el(4, { name: "Third" }),
        el(5, { name: "Fourth" }),
      ],
      3,
    );
    expect(out.map((c) => c.osmUrl.split("/").pop())).toEqual(["1", "3", "4"]);
  });
});
